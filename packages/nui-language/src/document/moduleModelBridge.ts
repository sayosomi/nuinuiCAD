import { staticSourceOwnerForStatement } from "../dsl/sourceLexicalNamespaceIndex";
import { currentRuntimeSourceValueOwnersFor } from "../dsl/dslSourceValueArgumentAuthority";
import { authoredNumericLiteralParts } from "../dsl/dslNumericLiteralMetadata";
import { argNameForParameter, constructionFor } from "../dsl/dslConstructions";
import type { CompiledDslDocument, DslDocumentData, StatementInfo } from "../dsl/dslDocument";
import type { DslStatement } from "../dsl/dslTypes";
import { coordinateComponent } from "../dsl/dslParameterSpanScanner";
import { quoteDslString } from "../dsl/dslTokens";
import {
  formatDslSourceReference,
  parseDslAuthoredGeometryOperandReference,
  parseDslSourceReference
} from "../dsl/dslReferenceTokens";
import { getParameterValue } from "../parameters/parameterAccess";
import { findParameterDefinition, getParameterDefinitions, type ParameterValueKind } from "../parameters/parameterDefinitions";
import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import { sourceOwnerForRuntimeElementId, type SourceOwner } from "../dsl/sourceOwnership";
import { applyLineSplices, buildTextPatch, rootGeometryDragSourceProofFor, UnappliedTextPatchError, type LineSplice } from "./textPatch";
import type { CanonicalDocumentValue } from "./canonicalDocument";
import type { CadElement } from "../types/geometry";

export type ModuleModelBridgeResult =
  | { status: "ready"; splices: LineSplice[] }
  | { status: "noop" }
  | { status: "unapplied"; reason: string };

type ChangedElement = { before: CadElement; after: CadElement; owner: SourceOwner };
type CharacterEdit = { from: number; to: number; replacement: string };
type ParameterEditResult =
  | { status: "ready"; edit: CharacterEdit }
  | { status: "unapplied"; reason: string };

const unapplied = (reason: string): ModuleModelBridgeResult => ({ status: "unapplied", reason });
const statementUnapplied = (reason: string): { status: "unapplied"; reason: string } => ({ status: "unapplied", reason });

type ElementDataComparison = "equal" | "different" | "ambiguous";

const compareElementDataValue = (
  left: unknown,
  right: unknown,
  activePairs: WeakMap<object, WeakSet<object>> = new WeakMap()
): ElementDataComparison => {
  if (Object.is(left, right)) return "equal";
  if (left === null || right === null || typeof left !== typeof right) return "different";
  if (typeof left !== "object" || typeof right !== "object") return "different";

  let leftPrototype: object | null;
  let rightPrototype: object | null;
  try {
    leftPrototype = Object.getPrototypeOf(left);
    rightPrototype = Object.getPrototypeOf(right);
  } catch {
    return "ambiguous";
  }
  if (leftPrototype !== rightPrototype) return "different";

  const leftIsArray = Array.isArray(left);
  const rightIsArray = Array.isArray(right);
  if (leftIsArray !== rightIsArray) return "different";
  if (!leftIsArray && leftPrototype !== Object.prototype && leftPrototype !== null) return "ambiguous";

  let rightPairs = activePairs.get(left);
  if (rightPairs?.has(right)) return "ambiguous";
  if (!rightPairs) {
    rightPairs = new WeakSet<object>();
    activePairs.set(left, rightPairs);
  }
  rightPairs.add(right);

  try {
    if (leftIsArray && rightIsArray) {
      const leftArray = left as unknown[];
      const rightArray = right as unknown[];
      if (leftArray.length !== rightArray.length) return "different";
      for (let index = 0; index < leftArray.length; index += 1) {
        const leftHasIndex = Object.hasOwn(leftArray, index);
        const rightHasIndex = Object.hasOwn(rightArray, index);
        if (leftHasIndex !== rightHasIndex) return "different";
        if (!leftHasIndex) continue;
        const comparison = compareElementDataValue(leftArray[index], rightArray[index], activePairs);
        if (comparison !== "equal") return comparison;
      }

      const extraArrayKeys = (value: unknown[]) => Reflect.ownKeys(value)
        .filter((key) => key !== "length" && !(typeof key === "string" && /^(?:0|[1-9]\d*)$/.test(key)));
      try {
        if (extraArrayKeys(leftArray).length > 0 || extraArrayKeys(rightArray).length > 0) return "ambiguous";
      } catch {
        return "ambiguous";
      }
      return "equal";
    }

    let leftKeys: (string | symbol)[];
    let rightKeys: (string | symbol)[];
    try {
      leftKeys = Reflect.ownKeys(left);
      rightKeys = Reflect.ownKeys(right);
    } catch {
      return "ambiguous";
    }
    if (leftKeys.some((key) => typeof key !== "string") || rightKeys.some((key) => typeof key !== "string")) {
      return "ambiguous";
    }

    const leftStringKeys = (leftKeys as string[]).sort();
    const rightStringKeys = (rightKeys as string[]).sort();
    const keys = [...new Set([...leftStringKeys, ...rightStringKeys])].sort();
    for (const key of keys) {
      let leftDescriptor: PropertyDescriptor | undefined;
      let rightDescriptor: PropertyDescriptor | undefined;
      try {
        leftDescriptor = Object.getOwnPropertyDescriptor(left, key);
        rightDescriptor = Object.getOwnPropertyDescriptor(right, key);
      } catch {
        return "ambiguous";
      }
      const leftIsData = leftDescriptor !== undefined && Object.hasOwn(leftDescriptor, "value");
      const rightIsData = rightDescriptor !== undefined && Object.hasOwn(rightDescriptor, "value");
      if ((leftDescriptor && !leftIsData) || (rightDescriptor && !rightIsData)) return "ambiguous";
      if (!leftDescriptor || !rightDescriptor) {
        const presentValue = leftDescriptor ? leftDescriptor.value : rightDescriptor?.value;
        // Optional CadElement fields may be omitted or explicitly undefined.
        if (presentValue === undefined) continue;
        return "different";
      }
      if (leftDescriptor.enumerable !== rightDescriptor.enumerable) return "ambiguous";
      const comparison = compareElementDataValue(leftDescriptor.value, rightDescriptor.value, activePairs);
      if (comparison !== "equal") return comparison;
    }
    return "equal";
  } finally {
    rightPairs.delete(right);
  }
};

const compareCadElementData = (before: CadElement, after: CadElement): ElementDataComparison => {
  // Element identity and the discriminant determine which complete model shape
  // is being compared; every nested data value is then checked by type.
  if (before.id !== after.id || before.type !== after.type) return "different";
  return compareElementDataValue(before, after);
};

const sameParameterValue = (left: unknown, right: unknown) =>
  Object.is(left, right) || JSON.stringify(left) === JSON.stringify(right);

const anchorSourceShape = (value: unknown): unknown => {
  if (!value || typeof value !== "object" || !("mode" in value)) return value;
  const anchor = value as Record<string, unknown>;
  switch (anchor.mode) {
    case "coordinate":
      return { mode: "coordinate" };
    case "reference":
      return { mode: "reference", pointId: anchor.pointId };
    case "derived":
      return { mode: "derived", elementId: anchor.elementId, pointKey: anchor.pointKey };
    case "none":
      return { mode: "none" };
    default:
      return value;
  }
};

const parameterKeysChanged = (before: CadElement, after: CadElement) => {
  const keys = new Set([
    ...getParameterDefinitions(before).map((definition) => definition.key),
    ...getParameterDefinitions(after).map((definition) => definition.key),
  ]);
  const changed = [...keys].filter((key) => !sameParameterValue(getParameterValue(before, key), getParameterValue(after, key)));
  const changedSet = new Set(changed);
  const syntheticCoordinateParents = new Set(
    changed
      .filter((key) => !key.endsWith(":x") && !key.endsWith(":y"))
      .filter((key) => changedSet.has(`${key}:x`) || changedSet.has(`${key}:y`))
      .filter((key) => sameParameterValue(
        anchorSourceShape(getParameterValue(before, key)),
        anchorSourceShape(getParameterValue(after, key))
      ))
  );
  return changed.filter((key) => !syntheticCoordinateParents.has(key));
};

const booleanLiteral = /^(?:true|false)$/;

const literalForValue = (kind: ParameterValueKind, value: unknown): string | null => {
  switch (kind) {
    case "number":
      return typeof value === "number" &&  Number.isFinite(value) ? `${value}` : null;
    case "boolean":
      return typeof value === "boolean" ? `${value}` : null;
    case "choice": {
      const literal = typeof value === "string" ? `@${value}` : "";
      return scanScalarSourceLiteral(literal)?.kind === "choice" ? literal : null;
    }
    case "text":
      return typeof value === "string" ? quoteDslString(value) : null;
    case "reference":
    case "lineEndpointReference":
    case "lineReference":
    case "lineReferenceList":
    case "pointReferenceList":
      return null;
    default:
      return null;
  }
};

const safeLiteralFor = (
  kind: ParameterValueKind,
  value: unknown,
  sourceValue: string
): string | null => {
  const replacement = literalForValue(kind, value);
  if (replacement === null) return null;
  switch (kind) {
    case "number": {
      const literal = authoredNumericLiteralParts(sourceValue);
      return literal ? replacement + sourceValue.slice(literal.raw.length) : null;
    }
    case "boolean":
      return booleanLiteral.test(sourceValue) ? replacement : null;
    case "choice":
      return scanScalarSourceLiteral(sourceValue)?.kind === "choice" ? replacement : null;
    case "text":
      return typeof value === "string" &&  /^(["']).*\1$/.test(sourceValue)
        ? quoteDslString(value)
        : null;
    case "reference":
    case "lineEndpointReference":
    case "lineReference":
    case "lineReferenceList":
    case "pointReferenceList":
      return null;
    default:
      return null;
  }
};

/** A semantic Module pick carries this canonical token explicitly. Raw
 * materialized IDs are intentionally rejected here so source adoption cannot
 * persist a private/runtime identity by accident. */
const moduleReferenceLiteralFor = (kind: ParameterValueKind, value: unknown, authored?: true): string | null => {
  const delimiter = authored ? "#" : ".";
  const qualified = (token: unknown) => {
    if (typeof token !== "string" || token.startsWith("module-runtime:")) return null;
    const member = authored ? parseDslAuthoredGeometryOperandReference(token) : null;
    if (member?.postfix?.length === 1 && member.postfix[0]?.kind === "member") return formatDslSourceReference(member);
    const parsed = parseDslSourceReference(token);
    return parsed.kind === "valid" && (!authored || !parsed.reference.property)
      ? formatDslSourceReference(parsed.reference) : null;
  };
  if (kind === "reference" && value && typeof value === "object" && "mode" in value) {
    const anchor = value as { mode?: string; pointId?: unknown; elementId?: unknown; pointKey?: unknown };
    if (anchor.mode === "reference") return qualified(anchor.pointId);
    if (anchor.mode === "derived") {
      const base = qualified(anchor.elementId);
      return base && typeof anchor.pointKey === "string" ? `${base}${delimiter}${anchor.pointKey}` : null;
    }
    return null;
  }
  if (kind === "lineEndpointReference" && value && typeof value === "object") {
    const endpoint = value as { lineId?: unknown; endpointKey?: unknown };
    const line = qualified(endpoint.lineId);
    return line && typeof endpoint.endpointKey === "string" ? `${line}${delimiter}${endpoint.endpointKey}` : null;
  }
  if (kind === "lineReference") return qualified(value);
  if (kind === "lineReferenceList" && Array.isArray(value)) {
    const tokens = value.map(qualified);
    return tokens.every((token): token is string => token !== null) ? `[${tokens.join(", ")}]` : null;
  }
  if (kind === "pointReferenceList" && Array.isArray(value)) {
    const tokens = value.map((item) => {
      if (!item || typeof item !== "object" || !("mode" in item)) return null;
      const anchor = item as { mode?: string; pointId?: unknown; elementId?: unknown; pointKey?: unknown };
      if (anchor.mode === "reference") return qualified(anchor.pointId);
      if (anchor.mode === "derived") {
        const base = qualified(anchor.elementId);
        return base && typeof anchor.pointKey === "string" ? `${base}${delimiter}${anchor.pointKey}` : null;
      }
      return null;
    });
    return tokens.every((token): token is string => token !== null) ? `[${tokens.join(", ")}]` : null;
  }
  return null;
};

const singlePhysicalSegment = (span: { segments: readonly { from: number; to: number }[] } | null | undefined) =>
  span?.segments.length === 1 ? span.segments[0] : null;

const lineStartOffsets = (sourceLines: readonly string[]) => {
  const starts: number[] = [];
  let offset = 0;
  for (const line of sourceLines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return starts;
};

const sourceStatementLines = (sourceLines: readonly string[], info: StatementInfo) =>
  sourceLines.slice(info.line - 1, info.endLine);

const applyCharacterEdits = (
  sourceLines: readonly string[],
  info: StatementInfo,
  edits: readonly CharacterEdit[]
): { status: "ready"; splice: LineSplice } | { status: "unapplied"; reason: string } | { status: "noop" } => {
  if (edits.length === 0) return { status: "noop" };
  const starts = lineStartOffsets(sourceLines);
  const blockStart = starts[info.line - 1];
  const oldLines = sourceStatementLines(sourceLines, info);
  let replacement = oldLines.join("\n");
  const ordered = [...edits].sort((left, right) => right.from - left.from);
  let previousFrom = Number.POSITIVE_INFINITY;
  for (const edit of ordered) {
    const from = edit.from - blockStart;
    const to = edit.to - blockStart;
    if (from < 0 || to < from || to > replacement.length || to > previousFrom) {
      return { status: "unapplied", reason: "Module call source spanがstatement範囲外です。" };
    }
    replacement = `${replacement.slice(0, from)}${edit.replacement}${replacement.slice(to)}`;
    previousFrom = from;
  }
  if (replacement === oldLines.join("\n")) return { status: "noop" };
  return {
    status: "ready",
    splice: { startLine: info.line, endLine: info.endLine, replacementLines: replacement.split("\n") }
  };
};

const sourceArgumentName = (element: CadElement, parameterKey: string) => {
  const coordinate = parameterKey.match(/^(.+):(x|y)$/);
  return argNameForParameter(element.type, coordinate?.[1] ?? parameterKey);
};

const statementCallCloseInText = (sourceText: string, source: DslStatement): number | null => {
  const segments = source.physicalSpan.segments;
  if (segments.length === 0) return null;
  const from = segments[0].from;
  const to = segments[segments.length - 1].to;
  const close = sourceText.lastIndexOf(")", to);
  return close >= from ? close : null;
};

const statementCallClose = (sourceLines: readonly string[], source: DslStatement): number | null =>
  statementCallCloseInText(sourceLines.join("\n"), source);

const statementOpenBraceInText = (sourceText: string, source: DslStatement): number | null => {
  const segments = source.physicalSpan.segments;
  if (segments.length === 0) return null;
  const from = segments[0].from;
  const to = segments[segments.length - 1].to;
  const open = sourceText.indexOf("{", from);
  return open >= from && open < to ? open : null;
};

const statementOpenBrace = (sourceLines: readonly string[], source: DslStatement): number | null =>
  statementOpenBraceInText(sourceLines.join("\n"), source);

type ArgumentInsertionSite = { kind: "call" | "group"; offset: number };
const argumentInsertionSite = (sourceText: string, source: DslStatement): ArgumentInsertionSite | "unsupported" | "missing" => {
  const construction = source.kind === "element" ? constructionFor(source.category, source.construction) : null;
  const supportsPositionalContainer = construction?.category === "if" || construction?.category === "for";
  const hasPositionalPayload = construction?.args.some(argument => argument.positional) ?? false;
  if ((source.kind !== "element" && source.kind !== "group") || (hasPositionalPayload && !supportsPositionalContainer)) {
    return "unsupported";
  }
  const close = statementCallCloseInText(sourceText, source);
  if (close !== null) return { kind: "call", offset: close };
  if (source.kind !== "group") return "missing";
  const open = statementOpenBraceInText(sourceText, source);
  return open === null ? "missing" : { kind: "group", offset: open };
};

const insertArgumentEdit = (
  sourceLines: readonly string[],
  source: DslStatement,
  argumentName: string,
  replacement: string
): ParameterEditResult => {
  const site = argumentInsertionSite(sourceLines.join("\n"), source);
  if (site === "unsupported") {
    return { status: "unapplied", reason: `要素 ${source.name || ""} の省略引数 ${argumentName} は安全に追加できません。` };
  }
  if (site === "missing") {
    return { status: "unapplied", reason: source.kind === "group"
      ? `要素 ${source.name || ""} のgroup argument insertion位置を解決できません。`
      : `要素 ${source.name || ""} の引数リスト終端を解決できません。` };
  }
  return {
    status: "ready",
    edit: { from: site.offset, to: site.offset, replacement: site.kind === "call"
      ? `${source.attrs.length > 0 ? ", " : ""}${argumentName}: ${replacement}`
      : `(${argumentName}: ${replacement}) ` }
  };
};

const parameterEditFor = (
  sourceLines: readonly string[],
  source: DslStatement,
  after: CadElement,
  parameterKey: string,
  authored?: true
): ParameterEditResult => {
  const argumentName = sourceArgumentName(after, parameterKey);
  if (!argumentName) {
    return { status: "unapplied", reason: `要素 ${after.name || after.id} の ${parameterKey} はsourceへ安全に戻せません。` };
  }
  const attribute = source.attrs.find((candidate) => candidate.key === argumentName);
  const physical = attribute?.physicalSpan;
  const segment = singlePhysicalSegment(physical);

  const coordinate = parameterKey.match(/^(.+):(x|y)$/);
  if (coordinate) {
    if (!attribute || !physical || !segment || physical.sourceRevision !== source.sourceRevision) {
      return { status: "unapplied", reason: `要素 ${after.name || after.id} の ${argumentName} source spanを解決できません。` };
    }
    const coordinateSpan = coordinateComponent(attribute.value, { start: 0, end: attribute.value.length }, coordinate[2] as "x" | "y");
    if (!coordinateSpan) {
      return { status: "unapplied", reason: `要素 ${after.name || after.id} のgeometry referenceをsourceへ逆変換しません。` };
    }
    const value = getParameterValue(after, parameterKey);
    const replacement = safeLiteralFor("number", value, attribute.value.slice(coordinateSpan.start, coordinateSpan.end));
    if (replacement === null) {
      return { status: "unapplied", reason: `要素 ${after.name || after.id} の ${parameterKey} はliteral source valueではありません。` };
    }
    return {
      status: "ready",
      edit: {
        from: segment.from + coordinateSpan.start,
        to: segment.from + coordinateSpan.end,
        replacement
      }
    };
  }

  const definition = parameterKey === "activity"
    ? { kind: "boolean" as const }
    : findParameterDefinition(after, parameterKey);
  if (!definition) {
    return { status: "unapplied", reason: `要素 ${after.name || after.id} の ${parameterKey} source parameter定義を解決できません。` };
  }
  const value = getParameterValue(after, parameterKey);
  const moduleReference = moduleReferenceLiteralFor(definition.kind, value, authored);
  if (moduleReference !== null) {
    if (!attribute || !physical || !segment || physical.sourceRevision !== source.sourceRevision) {
      return insertArgumentEdit(sourceLines, source, argumentName, moduleReference);
    }
    return { status: "ready", edit: { from: segment.from, to: segment.to, replacement: moduleReference } };
  }
  if (!attribute || !physical || !segment || physical.sourceRevision !== source.sourceRevision) {
    const replacement = literalForValue(definition.kind, value);
    if (replacement === null) {
      return { status: "unapplied", reason: `要素 ${after.name || after.id} の ${parameterKey} は省略引数として安全に追加できません。` };
    }
    return insertArgumentEdit(sourceLines, source, argumentName, replacement);
  }
  const replacement = safeLiteralFor(definition.kind, value, attribute.value);
  if (replacement === null) {
    return { status: "unapplied", reason: `要素 ${after.name || after.id} の ${parameterKey} はgeometry referenceまたはsource-owned expressionです。` };
  }
  return { status: "ready", edit: { from: segment.from, to: segment.to, replacement } };
};

const knotParameterSite=(compiled:CompiledDslDocument,source:DslStatement,element:CadElement,key:string)=>{
  const current=currentRuntimeSourceValueOwnersFor(compiled)(element);
  const slot=current?.argument.statement===source?current.argument.byParameter(key):null;
  const physical=slot?.segments.length===1?slot.segments[0]:undefined;
  return physical?{...physical,authoredValue:compiled.spans.sourceMap.source.slice(physical.from,physical.to)}:null;
};

/** Check the existing Source owner and authored numeric sites without
 * constructing a candidate or a patch. Caller proves the current frame; a
 * saved external definition or a missing/ambiguous span is not edit authority. */
export const geometryDragSourceProofFor = (
  compiled: CompiledDslDocument,
  route: "root" | "module"
) => {
  if (route === "root") return rootGeometryDragSourceProofFor(compiled);
  const sourceMap=compiled.spans.sourceMap;
  const owners=currentRuntimeSourceValueOwnersFor(compiled);
  return (element:CadElement,parameterKeys:readonly string[]):boolean=>{
    if(!parameterKeys.length)return false;
    const current=owners(element);
    if(!current)return false;
    const {argument}=current,source=argument.statement;
    return parameterKeys.every(key=>{
      if(argument.definitionFor(key)?.kind!=="number")return false;
      if(element.type==="bezierCurve"&&key.startsWith("intermediate:")){
        const slot=argument.byParameter(key);
        const site=slot?.segments.length===1?slot.segments[0]:undefined;
        return !!site&&authoredNumericLiteralParts(sourceMap.source.slice(site.from,site.to))!==null;
      }
      const name=sourceArgumentName(element,key);
      if(!name)return false;
      const attributes=source.attrs.filter(candidate=>candidate.key===name);
      if(attributes.length===0)return typeof argumentInsertionSite(sourceMap.source,source)!=="string";
      if(attributes.length!==1)return false;
      const attribute=attributes[0]!,slot=argument.byParameter(key);
      const site=slot?.segments.length===1?slot.segments[0]:undefined;
      if(!site||attribute.physicalSpan?.sourceRevision!==sourceMap.sourceRevision||
        !singlePhysicalSegment(attribute.physicalSpan)||sourceMap.source.slice(site.from,site.to)!==attribute.value)return false;
      return authoredNumericLiteralParts(attribute.value)!==null;
    });
  };
};

/** Exact editable token shared by relative between/onLine drag variants.
 * The runtime owner is established by the common value-argument authority;
 * this applies only the relative-station operation's explicit-literal gate. */
export const relativePathStationSourceProofFor=(compiled:CompiledDslDocument)=>{
  const owners=currentRuntimeSourceValueOwnersFor(compiled);
  return (element:CadElement)=>{
    if(element.type!=="divisionPoint"&&element.type!=="lineDivisionPoint")return null;
    const current=owners(element);
    const namespace=compiled.sourceLexicalNamespace;
    if(!current||!namespace)return null;
    const {owner,argument}=current;
    const boundary=staticSourceOwnerForStatement(namespace,owner.sourceStatementIndex)?.boundary;
    if(owner.kind==="ordinary"?boundary?.kind!=="root":owner.kind!=="moduleBody"||boundary?.kind!=="module")return null;
    const statement=argument.statement;
    const expected=element.type==="divisionPoint"?"between":"onLine";
    if(statement.construction!==expected||!statement.name)return null;
    if(element.type==="divisionPoint"){
      for(const [name,anchor] of [["start",element.startPoint],["end",element.endPoint]] as const){
        if(anchor.mode!=="coordinate")continue;
        const attrs=statement.attrs.filter(attr=>attr.key===name);
        if(attrs.length!==1)return null;
        const source=attrs[0]!.value.trim();
        for(const component of ["x","y"] as const){
          const span=coordinateComponent(source,{start:0,end:source.length},component);
          const literal=span&&authoredNumericLiteralParts(source.slice(span.start,span.end).trim());
          if(!literal||!Number.isFinite(Number(literal.raw))||Number(literal.raw)!==anchor[component])return null;
        }
      }
    }
    const key=element.placement.kind;
    const editable=argument.byParameter(key);
    const site=editable?.segments.length===1?editable.segments[0]:undefined;
    if(!site||!editable||argument.definitionFor(key)?.kind!=="number")return null;
    const attributes=statement.attrs.filter(attr=>attr.key===editable.target.key);
    const attribute=attributes.length===1?attributes[0]:undefined;
    const map=compiled.spans.sourceMap;
    if(!attribute||attribute.physicalSpan?.sourceRevision!==map.sourceRevision||
        map.source.slice(site.from,site.to)!==attribute.value)return null;
    const literal=authoredNumericLiteralParts(attribute.value);
    const value=literal?Number(literal.raw):NaN;
    if(!literal||!Number.isFinite(value)||typeof element.placement.value!=="number"||
        value!==element.placement.value)return null;
    return {sourceStatementId:owner.sourceStatementId,sourceStatementIndex:owner.sourceStatementIndex,
      sourceRevision:map.sourceRevision,ownerKind:owner.kind,parameterKey:key,value,
      tokenFrom:site.from,tokenTo:site.from+literal.raw.length};
  };
};

/** Exact authored scope for the ordinary locked-start Bézier gesture. The
 * inverse of an editable-parameter test cannot prove an expression owner:
 * missing or ambiguous owners are rejected here, as are omitted lengths. */
export const lockedBezierStartLengthSourceProof = (compiled: CompiledDslDocument, element: CadElement) => {
  if (element.type !== "bezierCurve" || !compiled.moduleRuntimeContext?.valid || !compiled.statementMap) return null;
  const sourceMap = compiled.spans.sourceMap;
  if (compiled.statementMap.sourceRevision !== sourceMap.sourceRevision) return null;
  const current=currentRuntimeSourceValueOwnersFor(compiled)(element);
  const owner=current?.owner;
  if(owner?.kind!=="moduleBody"||owner.source?.kind!=="root-current"||
    owner.sourceDocumentId!==compiled.moduleRuntimeContext.rootDocumentId||!current)return null;
  const {argument}=current;
  const attribute=(parameterKey:string)=>{
    const slot=argument.byParameter(parameterKey),site=slot?.segments.length===1?slot.segments[0]:undefined;
    if(!slot||!site)return null;
    const attrs=argument.statement.attrs.filter(attr=>attr.key===slot.target.key);
    if(attrs.length!==1||attrs[0]!.physicalSpan?.sourceRevision!==sourceMap.sourceRevision)return null;
    return sourceMap.source.slice(site.from,site.to)===attrs[0]!.value?{attr:attrs[0]!,site}:null;
  };
  const angle=attribute("startHandleAngleDeg"),length=attribute("startHandleLength");
  if (!angle || !length || authoredNumericLiteralParts(angle.attr.value)) return null;
  const literal = authoredNumericLiteralParts(length.attr.value);
  if (!literal || !Number.isFinite(Number(literal.raw))) return null;
  const binding = (compiled.materializedNumericBindings ?? []).filter(entry =>
    entry.elementId === element.id && entry.binding.parameterKey === "startHandleAngleDeg");
  if (binding.length !== 1 || binding[0]!.binding.typedExpression?.type?.kind !== "number") return null;
  return { sourceStatementId: owner.sourceStatementId, sourceRevision: sourceMap.sourceRevision,
    angle: angle.attr.value, length: length.attr.value, lengthValue: Number(literal.raw),
    tokenFrom: length.site.from, tokenTo: length.site.from + literal.raw.length };
};

/** Serialize one resolved authored owner while preserving its source spans and
 * rejecting any change that cannot be represented as a safe statement edit. */
export const serializeOwnedElement = (
  compiled: CompiledDslDocument,
  owner: SourceOwner,
  before: CadElement,
  after: CadElement
): { status: "ready"; splice: LineSplice } | { status: "unapplied"; reason: string } | { status: "noop" } => {
  const source = compiled.statements[owner.sourceStatementIndex];
  if (!source || (source.kind !== "element" && source.kind !== "group")) {
    return { status: "unapplied", reason: `要素 ${after.id} のsource ownerがgeometry statementではありません。` };
  }
  if (before.type !== after.type || before.name !== after.name || before.parentGroupId !== after.parentGroupId ||
      before.conditionalBranch !== after.conditionalBranch) {
    return { status: "unapplied", reason: `要素 ${after.name || after.id} の構造変更はModule source bridgeで扱えません。` };
  }

  if (compiled.namespaceTransition && (before.activity !== after.activity ||
      before.enabled !== after.enabled || before.visible !== after.visible)) {
    return statementUnapplied("enabled・visible は廃止されました。表示はCanvasのレイヤーで変更してください。");
  }
  const rawChangedKeys = parameterKeysChanged(before, after);
  // A coordinate anchor exposes synthetic `:x`/`:y` coordinate parameters.
  // When a pick adopts a canonical Module reference, the anchor root changes
  // from coordinate to reference && only that root source span is authored;
  // attempting to patch the now-nonexistent coordinate children would reject
  // the otherwise valid semantic reference adoption.
  const changedKeys = rawChangedKeys.filter((key) => {
    const coordinate = key.match(/^(.+):(x|y)$/);
    if (!coordinate || !rawChangedKeys.includes(coordinate[1])) return true;
    const nextAnchor = getParameterValue(after, coordinate[1]);
    return !nextAnchor || typeof nextAnchor !== "object" || !("mode" in nextAnchor) ||
      (nextAnchor as { mode?: unknown }).mode === "coordinate";
  });
  if (changedKeys.length === 0) {
    if (!sameParameterValue(before, after)) {
      return { status: "unapplied", reason: `要素 ${after.name || after.id} の未対応model差分をsourceへ適用できません。` };
    }
    return { status: "noop" };
  }

  const edits: CharacterEdit[] = [];
  for (const parameterKey of changedKeys) {
    if (before.type === "bezierCurve" && after.type === "bezierCurve" && parameterKey.startsWith("intermediate:")) {
      const site = knotParameterSite(compiled, source, before, parameterKey);
      const definition = findParameterDefinition(after, parameterKey);
      const replacement = definition && site
        ? safeLiteralFor(definition.kind, getParameterValue(after, parameterKey), site.authoredValue) : null;
      if (!site || replacement === null) return { status: "unapplied", reason: `Knot target ${parameterKey} has no unique current source proof.` };
      edits.push({ from: site.from, to: site.to, replacement });
      continue;
    }
    const result = parameterEditFor(compiled.sourceLines, source, after, parameterKey,
      (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles);
    if (result.status === "unapplied") return result;
    edits.push(result.edit);
  }
  const close = statementCallClose(compiled.sourceLines, source);
  const insertionAnchor = close ?? (source.kind === "group" ? statementOpenBrace(compiled.sourceLines, source) : null);
  const insertions = insertionAnchor === null
    ? []
    : edits.filter((edit) => edit.from === insertionAnchor && edit.to === insertionAnchor);
  if (insertionAnchor !== null && insertions.length > 1) {
    const insertionText = close !== null
      ? insertions
        .map((edit) => source.attrs.length > 0 ? edit.replacement.replace(/^,\s*/, "") : edit.replacement)
        .join(", ")
      : insertions
        .map((edit) => edit.replacement.replace(/^\(|\)\s*$/g, ""))
        .join(", ");
    const nonInsertions = edits.filter((edit) => edit.from !== insertionAnchor || edit.to !== insertionAnchor);
    edits.splice(0, edits.length, ...nonInsertions, { from: insertionAnchor,
      to: insertionAnchor,
      replacement: close !== null
        ? `${source.attrs.length > 0 ? ", " : ""}${insertionText}`
        : `(${insertionText}) `
    });
  }
  const patched = applyCharacterEdits(compiled.sourceLines, owner.statement, edits);
  return patched;
};

/**
 * Build the narrow owner-level patch used by source-writing runtime surfaces.
 * The caller supplies the already-resolved authored owner; this function keeps
 * source freshness and the existing element serializer as the only authority.
 */
export const buildModuleOwnerElementPatch = (
  current: CanonicalDocumentValue,
  owner: SourceOwner,
  before: CadElement,
  after: CadElement
): ModuleModelBridgeResult => {
  if (current.docText !== current.sourceText) {
    return unapplied("fatalな編集中テキストがあるためModule source bridgeを適用できません。");
  }
  const currentStatement = current.doc.statementMap.statementRangeById.get(owner.sourceStatementId);
  if (
    !currentStatement ||
    currentStatement.statementIndex !== owner.sourceStatementIndex ||
    currentStatement.sourceRevision !== current.doc.statementMap.sourceRevision
  ) {
    return unapplied("Module source ownerのstatement spanが古くなっています。");
  }
  const result = serializeOwnedElement(current.doc, owner, before, after);
  if (result.status === "unapplied") return result;
  if (result.status === "noop") return { status: "noop" };
  try {
    applyLineSplices(current.sourceText, [result.splice]);
  } catch (error) {
    return unapplied(error instanceof Error ? error.message : String(error));
  }
  return { status: "ready", splices: [result.splice] };
};

const sameElementIdSequence = (before: readonly CadElement[], after: readonly CadElement[]) =>
  before.length === after.length && before.every((element, index) => element.id === after[index]?.id);

/**
 * Build a source-only patch for a Module document. Runtime materialized
 * elements are never passed to the normal element serializer; only their
 * resolved source owner is patched, once per authored statement.
 */
export const buildModuleModelPatch = (
  current: CanonicalDocumentValue,
  afterDocument: DslDocumentData
): ModuleModelBridgeResult => {
  const compiled = current.doc;
  if (!compiled.moduleMaterialization) return { status: "unapplied", reason: "Module materializationがありません。" };
  if (compiled.document.evaluationLimitIndex !== afterDocument.evaluationLimitIndex) {
    return unapplied("Module文書のstop境界変更はsource-owned mutationとして扱えません。");
  }
  if (!sameElementIdSequence(compiled.document.elements, afterDocument.elements)) {
    return unapplied("Module文書の要素追加・削除・並べ替えはsource mutationとして表現できません。");
  }

  const oldById = new Map(compiled.document.elements.map((element) => [element.id, element]));
  const changed: ChangedElement[] = [];
  for (const after of afterDocument.elements) {
    const before = oldById.get(after.id);
    if (!before || compareCadElementData(before, after) === "equal") continue;
    const owner = sourceOwnerForRuntimeElementId(compiled, after.id);
    if (!owner) return unapplied(`要素 ${after.name || after.id} のsource ownerを解決できません。`);
    changed.push({ before, after, owner });
  }

  const splices: LineSplice[] = [];
  const elementBySourceStatementId = new Map<string, ChangedElement>();
  for (const entry of changed) {
    if (entry.owner.kind === "moduleInstance") {
      // A call occurrence is not an editable drawable. Public nui1 no
      // longer has instance activity options; Canvas Layer view changes
      // belong to the view, and instance arguments are authored Source.
      return unapplied("Module実体の状態はモデル差分からSourceへ書き戻せません。");
    }
    const existing = elementBySourceStatementId.get(entry.owner.sourceStatementId);
    if (existing && existing.after !== entry.after) {
      const first = serializeOwnedElement(compiled, existing.owner, existing.before, existing.after);
      const second = serializeOwnedElement(compiled, entry.owner, entry.before, entry.after);
      if (first.status === "unapplied" || second.status === "unapplied") return unapplied("同一definition source ownerへのruntime変更が競合しています。");
      if (first.status === "ready" && second.status === "ready" &&
          JSON.stringify(first.splice.replacementLines) !== JSON.stringify(second.splice.replacementLines)) {
        return unapplied("同一definition source ownerへのruntime変更が競合しています。");
      }
      continue;
    }
    elementBySourceStatementId.set(entry.owner.sourceStatementId, entry);
  }
  for (const entry of elementBySourceStatementId.values()) {
    const result = serializeOwnedElement(compiled, entry.owner, entry.before, entry.after);
    if (result.status === "unapplied") return result;
    if (result.status === "ready") splices.push(result.splice);
  }

  // With element IDs, authored names, and containment unchanged, identical
  // output collections mean there is no output Source edit. Planning one
  // would try to serialize a public placement origin using a runtime point ID
  // that is absent from the ordinary-owner projection.
  if (
    compiled.document.layouts !== afterDocument.layouts ||
    compiled.document.printOutputs !== afterDocument.printOutputs ||
    compiled.document.svgOutputs !== afterDocument.svgOutputs
  ) {
    const sourceElements = afterDocument.elements.filter((element) => {
      const owner = sourceOwnerForRuntimeElementId(compiled, element.id);
      return owner?.kind === "ordinary";
    });
    try {
      splices.push(...buildTextPatch({ old: compiled,
        newDocument: { ...afterDocument, elements: sourceElements },
        skipElements: true
      }));
    } catch (error) {
      if (error instanceof UnappliedTextPatchError) return unapplied(error.message);
      return unapplied(error instanceof Error ? error.message : String(error));
    }
  }

  splices.sort((left, right) => left.startLine - right.startLine);
  for (let index = 1; index < splices.length; index += 1) {
    if (splices[index - 1].endLine >= splices[index].startLine) {
      return unapplied("Module source patchのstatement範囲が重複しています。");
    }
  }
  if (splices.length === 0) return { status: "noop" };
  // Validate the combined old-coordinate patch before canonicalDocument
  // recompiles it. This also rejects malformed source span edits without any
  // mutation || runtime serialization fallback.
  applyLineSplices(current.sourceText, splices);
  return { status: "ready", splices };
};
