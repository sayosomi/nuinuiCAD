import { constructionInputMetadata } from "./dslConstructionInputMetadata";
import { numericConstructionInputBindingIdFor } from "./rootNumericConstructionInputs";
import { preservesGeometrySetSelections } from "./geometrySetSelection";
import { pairModuleGeometryConstOccurrences } from "./moduleGeometryConstProof";
import { queryDslAuthoredStatementCaretOwnership } from "./dslNavigationQuery";
import { authoredLogicalStatementEnvelopeAtIndex, authoredPhysicalOwnerForRange, authoredStatementIdentityAt, safePhysicalSegments,sourceAndCompiledMatch, sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { sourceOperationGraphRootForSnapshot } from "../document/sourceOperationAuthority";
import { DEFAULT_SOURCE_LAYER_ID, resolveSourceStyleDeclaration } from "./sourceLexicalNamespaceIndex";
import { compileAuthoredSourceOperationCandidate } from "../document/sourceAuthoredOperationCandidate";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import type { OutputLayerSelector } from "../model/cadDocumentTypes";
import { typedDependencyEndpointId, type TypedDependencyEdge, type TypedDependencyEndpoint } from "../scalars/typedDependencyGraph";
import type { CompiledDslDocument } from "./dslDocument";
import type { LastGoodDslDocument } from "../document/canonicalDocument";
import type { DslDiagnostic, DslStatement } from "./dslTypes";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey } from "./dslSemanticOccurrenceIndex";
import { constructionFor, constructionSpecsFor, type DslConstructionSpec } from "./dslConstructions";
import type { DslPhysicalSpan, SourceSnapshot } from "./logicalStatementSourceMap";

export type GeometryConstConversionDirection = "to-const" | "to-drawable";

export type GeometryConstConversionHeader = {
  statementIndex: number;
  statementId: string;
  construction: string;
  from: number;
  to: number;
  expectedText: string;
  newText: string;
};

const oneRange = (span: DslPhysicalSpan | null | undefined, source: SourceSnapshot) => {
  const segments=safePhysicalSegments(source,span);
  return segments?.length===1?segments[0]!:null;
};

const sameRange = (a: { from: number; to: number }, b: { from: number; to: number }) =>
  a.from === b.from && a.to === b.to;

/** Trust the compiler-owned assignment and all its current coordinates, not
 * the mere presence, absence or spelling of an authored Layer token. */
const authoredLayerAssignment = (compiled: CompiledDslDocument, index: number, source: SourceSnapshot) => {
  const statement = compiled.statements[index];
  const map = compiled.statementMap;
  const id = map?.statementIdByStatementIndex?.get(index);
  const row = compiled.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(index);
  if (!statement || !id || map?.sourceRevision !== source.sourceRevision ||
      map.statementIndexByStatementId?.get(id) !== index || statement.sourceRevision !== source.sourceRevision) return null;
  if (!row) return statement.layerReference === undefined && !statement.layerReferenceSpan &&
    !statement.layerReferencePhysicalSpan && statement.kind !== "element" ? { row: null, range: null } : null;
  if (row.sourceStatementId !== id || row.statementIndex !== index || !row.layerIdentity ||
      ((row.layerName === "default") !== (row.layerIdentity === DEFAULT_SOURCE_LAYER_ID))) return null;
  if (!row.explicit) return statement.layerReference === undefined && !statement.layerReferenceSpan &&
    !statement.layerReferencePhysicalSpan && !row.referenceSpan && !row.referencePhysicalSpan &&
    row.layerIdentity === DEFAULT_SOURCE_LAYER_ID && statement.kind === "element" ? { row, range: null } : null;
  const span = statement.layerReferenceSpan;
  if (!statement.layerReference || row.layerName !== statement.layerReference || !span || !row.referenceSpan ||
      span.start !== row.referenceSpan.start || span.end !== row.referenceSpan.end) return null;
  const range = oneRange(statement.layerReferencePhysicalSpan, source);
  const assignment = oneRange(row.referencePhysicalSpan, source);
  const authored = oneRange(exactPhysicalSpan(compiled.spans, statement, span), source);
  return range && assignment && authored && sameRange(range, assignment) && sameRange(range, authored) &&
    source.normalizedSource.slice(range.from, range.to) === statement.layerReference ? { row, range } : null;
};

const authoredStyleSelectors = (compiled: CompiledDslDocument, index: number, source: SourceSnapshot, target: boolean) => {
  const statement = compiled.statements[index];
  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  const owner = map?.statementIdByStatementIndex?.get(index);
  if (!statement || !namespace || !owner || map?.sourceRevision !== source.sourceRevision ||
      map.statementIndexByStatementId?.get(owner) !== index || statement.sourceRevision !== source.sourceRevision) return null;
  const rows = namespace.styleSelectorsByStatementIndex.get(index) ?? [];
  const lists = [{ data: statement, partIndex: null as number | null }];
  // The parser projects extract part tokens through their owning extract
  // statement, not through the generated drawable for that part.
  const authoredLists: readonly { data: Pick<typeof statement, "modifierNames" | "modifierNameSpans" | "modifierNamePhysicalSpans">; partIndex: number | null }[] =
    statement.kind === "extract" ? [...lists, ...statement.parts.map((data, partIndex) => ({ data, partIndex }))] : lists;
  const proof = [];
  let rowIndex = 0;
  let previousEnd = -1;
  for (const { data, partIndex } of authoredLists) {
    const names = data.modifierNames ?? [];
    const spans = data.modifierNameSpans ?? [];
    const physical = data.modifierNamePhysicalSpans ?? [];
    if (names.length !== spans.length || names.length !== physical.length) return null;
    for (const [slot, name] of names.entries()) {
      const row = rows[rowIndex++];
      const span = spans[slot];
      if (!row || !span || row.name !== name || row.partIndex !== partIndex || row.slot !== slot ||
          row.span.start !== span.start || row.span.end !== span.end) return null;
      const range = oneRange(physical[slot], source);
      const recorded = oneRange(row.physicalSpan, source);
      const projected = oneRange(exactPhysicalSpan(compiled.spans, statement, span), source);
      if (!range || !recorded || !projected || !sameRange(range, recorded) || !sameRange(range, projected) ||
          range.from < previousEnd || source.normalizedSource.slice(range.from, range.to) !== name) return null;
      previousEnd = range.to;

      const lexical = resolveSourceStyleDeclaration(namespace, compiled.statements, index, name);
      const resolution = lexical.kind === "resolved" ? "resolved" : lexical.kind === "ambiguous" ? "ambiguous" : "unresolved";
      if (row.resolution !== resolution) return null;
      const declaration = row.declaration;
      if (lexical.kind === "resolved") {
        if (!declaration || declaration !== lexical.declaration || declaration.kind !== "style" ||
            declaration.name !== name || !namespace.styleDeclarations.includes(declaration) ||
            compiled.statements[declaration.statementIndex] !== declaration.statement ||
            declaration.statement.kind !== "modifierDefinition" || declaration.statement.name !== name ||
            declaration.statement.sourceRevision !== source.sourceRevision ||
            map.statementIdByStatementIndex?.get(declaration.statementIndex) !== declaration.statementId ||
            map.statementIndexByStatementId?.get(declaration.statementId) !== declaration.statementIndex ||
            namespace.scopeIndex.scopeOfStatement.get(declaration.statementIndex) !== declaration.scopeId) return null;
      } else if (target || declaration !== null) return null;

      proof.push({ owner, partIndex, slot, name, resolution, declarationId: declaration?.statementId ?? null, range });
    }
  }
  return rowIndex === rows.length ? proof : null;
};

const acceptedSpec = (spec: DslConstructionSpec | null): spec is DslConstructionSpec & {
  category: "point" | "line" | "arc" | "curve";
  pureValueInterface: "point" | "line" | "path";
} => !!spec?.pureValueInterface && (
  spec.category === "point" || spec.category === "line" || spec.category === "arc" || spec.category === "curve"
);

type SourceRange = { from: number; to: number };
type SourceEvidence = {
  statementIndex: number;
  statementId: string;
  sourceRevision: number;
  range: SourceRange;
  expectedText: string;
};
type TransformConstruction = Extract<DslStatement, { kind: "transformation" }>["construction"];
type RefusalDetail =
  | { kind: "transformation"; name: string; locations: readonly (SourceEvidence & { operation: TransformConstruction })[] }
  | { kind: "unsupported-construction"; construction: string }
  | { kind: "alias" }
  | { kind: "exported-target" }
  | { kind: "layout-origin"; name: string; location?: SourceEvidence }
  | { kind: "drawable-dependency"; name: string; consumer: string; location?: SourceEvidence }
  | { kind: "unresolved-reference"; name: string; reference: string; location: SourceEvidence };
type HeaderRefusal = { refusal: RefusalDetail };
const outsideAuthoredStatement = Symbol("outside-authored-statement");

const sourceEvidence = (
  source: SourceSnapshot, compiled: LastGoodDslDocument, statementIndex: number, range: SourceRange
): SourceEvidence | undefined => {
  const owner=authoredPhysicalOwnerForRange(source,compiled,range);
  if(owner.status!=="ready"||owner.statementIndex!==statementIndex)return;
  return {statementIndex,statementId:owner.statementId,sourceRevision:source.sourceRevision,
    range,expectedText:source.normalizedSource.slice(range.from,range.to)};
};

const conversionStatementOwner=(source:SourceSnapshot,compiled:CompiledDslDocument,caret:number)=>
  queryDslAuthoredStatementCaretOwnership(source,compiled,caret,()=>true,true);

/** A local Module-owned onLine target needs the evaluated Module graph.
 * Other locally authored conversion targets keep the normal Source snapshot. */
export const usesLocalModuleGraphForGeometryConstConversion = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number
): boolean => {
  if (!compiled.moduleRuntimeContext || compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return false;
  const owner=conversionStatementOwner(source,compiled,caret);
  const statement=owner.status==="ready"?compiled.statements[owner.statementIndex]:undefined;
  const parent = statement?.enclosing?.statementIndex;
  return statement?.kind === "element" && statement.construction === "onLine" &&
    parent !== undefined && compiled.statements[parent]?.kind === "moduleDefinition";
};

type HeaderTarget = Omit<GeometryConstConversionHeader, "expectedText" | "newText"> & {
  replacementKind: string;
  separator: string;
  name: string;
  valueInterface?: "point" | "line" | "path";
};

const selectGeometryConstConversionTarget = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caretOffset: number,
  direction: GeometryConstConversionDirection,
  knownOwner?: ReturnType<typeof conversionStatementOwner>
): HeaderTarget | HeaderRefusal | typeof outsideAuthoredStatement | null => {
  const text = source.normalizedSource;
  if (!Number.isSafeInteger(caretOffset) || caretOffset < 0 || caretOffset > text.length || text.includes("\r") ||
    !compiled.document || !compiled.statementMap || compiled.majorVersion !== 1 ||
    !sourceAndCompiledMatch(source,compiled)||
    (compiled.moduleRuntimeContext&&sourceOperationGraphRootForSnapshot(compiled,source).status!=="ready"))return null;
  const owner=knownOwner??conversionStatementOwner(source,compiled,caretOffset);
  if(owner.status==="missing"){
    // Absence is only proven when the authored fragments themselves are current.
    // A missing or inconsistent projection must keep the generic rejection.
    const map = compiled.statementMap;
    if (!map.statementIdByStatementIndex || map.sourceRevision !== source.sourceRevision ||
        map.statements.length !== compiled.statements.length) return null;
    for (const [index, statement] of compiled.statements.entries()) {
      const row = map.statements[index];
      if (!statement || !row || row.statementIndex !== index || row.sourceRevision !== source.sourceRevision ||
          row.kind !== statement.kind || row.line !== statement.line || row.endLine !== statement.endLine) return null;
      const physical = statement.physicalSpan;
      const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
      if (statement.sourceRevision !== source.sourceRevision || statement.documentRange.sourceRevision !== source.sourceRevision ||
          physical.sourceRevision !== source.sourceRevision || logical?.range.sourceRevision !== source.sourceRevision ||
          logical.range.to !== statement.documentRange.to || physical.segments.length === 0 ||
          physical.segments.length !== logical.segments.length ||
          !physical.segments.every(({ from, to }, fragmentIndex) =>
            from >= 0 && from < to && to <= text.length &&
            from === logical.segments[fragmentIndex]?.from && to === logical.segments[fragmentIndex]?.to)) return null;
    }
    return outsideAuthoredStatement;
  }
  if(owner.status!=="ready")return null;
  const index=owner.statementIndex,envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,index);
  const identity=authoredStatementIdentityAt(compiled,index);
  if(!envelope||identity.status!=="ready"||compiled.statementMap.statementIndexByStatementId?.get(identity.statementId)!==index)return null;
  const {statement}=envelope,statementId=identity.statementId;
  if (statement.opensBlock ||
      !compiled.sourceLexicalNamespace || !authoredLayerAssignment(compiled, index, source)) return null;
  const keyword = oneRange(statement.keywordPhysicalSpan, source);
  const name = oneRange(statement.namePhysicalSpan, source);
  if (!keyword || !name || keyword.to >= name.from ||
    !/^[\t ]+$/.test(text.slice(keyword.to, name.from)) || text.slice(name.from, name.to) !== statement.name) return null;
  const separator = text.slice(keyword.to, name.from);
  let spec: DslConstructionSpec | null;
  let to: number;
  if (direction === "to-const") {
    if (statement.kind !== "element" || statement.extractPart ||
      text.slice(keyword.from, keyword.to) !== statement.category) return null;
    if (statement.exported) return { refusal: { kind: "exported-target" } };
    spec = constructionFor(statement.category, statement.construction);
    if (!acceptedSpec(spec) || spec.elementType !== statement.type) {
      return spec && spec.elementType === statement.type && !spec.pureValueInterface
        ? { refusal: { kind: "unsupported-construction", construction: spec.construction } }
        : null;
    }
    to = name.to;
  } else {
    if (statement.kind !== "typedDeclaration" ||
      text.slice(keyword.from, keyword.to) !== "const" || !statement.valueType) return null;
    if (statement.exported) return { refusal: { kind: "exported-target" } };
    const annotation = oneRange(statement.payloadPhysicalSpans?.type, source);
    if (!annotation || annotation.from < name.to ||
      !/^[\t ]*:[\t ]*$/.test(text.slice(name.to, annotation.from))) return null;
    const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
    const checked=analysis?.geometryValuesByStatementIndex.get(index);
    const authored=analysis?.authoredGeometryConstructionByStatementId?.get(statementId);
    if(!checked||checked.statementId!==statementId||analysis?.geometryValuesByStatementId.get(statementId)!==checked)return null;
    if(!checked.construction||!authored){
      const values=(compiled.geometryValueProgram??[]).filter(entry=>entry.sourceStatementId===statementId);
      return checked.initializer||checked.valueExpression?.kind==="reference"||
        (values.length===1&&values[0]!.construction.kind==="reference")?{refusal:{kind:"alias"}}:null;
    }
    const construction=authored;
    const specs = constructionSpecsFor(construction)
      .filter(acceptedSpec).filter(candidate => candidate.pureValueInterface === statement.valueType?.kind);
    if (specs.length !== 1) return null;
    spec = specs[0]!;

    to = annotation.to;
  }
  const headerOwner=authoredPhysicalOwnerForRange(source,compiled,{from:keyword.from,to});
  if(headerOwner.status!=="ready"||headerOwner.statementId!==statementId||headerOwner.statementIndex!==index)return null;
  const selectors = authoredStyleSelectors(compiled, index, source, true);
  if (!selectors || selectors.some(({ range }) => range.from < to)) return null;
  return {
    statementIndex: index,
    statementId,
    construction: spec.construction,
    from: keyword.from,
    to,
    replacementKind: direction === "to-const" ? "const" : spec.category,
    separator, name: statement.name!,
    ...(direction === "to-const" ? { valueInterface: spec.pureValueInterface } : {})
  };
};

const selectGeometryConstConversionHeader = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number, direction: GeometryConstConversionDirection
): GeometryConstConversionHeader | HeaderRefusal | typeof outsideAuthoredStatement | null => {
  const target = selectGeometryConstConversionTarget(source, compiled, caret, direction);
  if (!target || target === outsideAuthoredStatement || "refusal" in target) return target;
  const { replacementKind, separator, name, valueInterface, ...header } = target;
  return {
    ...header,
    expectedText: source.normalizedSource.slice(header.from, header.to),
    newText: `${replacementKind}${separator}${name}${valueInterface ? `: ${valueInterface}` : ""}`
  };
};

/** Header eligibility is shared with invocation; listing never builds an edit. */
export const geometryConstConversionDirectionAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number, anchor: number
): GeometryConstConversionDirection | null => {
  if (!exactDocument(compiled) || compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return null;
  const owner=conversionStatementOwner(source,compiled,caret);
  if(owner.status!=="ready")return null;
  const statement=compiled.statements[owner.statementIndex];
  if(!statement)return null;
  const valueKind = statement.kind === "typedDeclaration" ? statement.valueType?.kind : undefined;
  const direction = statement.kind === "element" ? "to-const"
    : valueKind === "point" || valueKind === "line" || valueKind === "path" ? "to-drawable" : null;
  if (!direction) return null;
  if (anchor !== caret) {
    const selected=conversionStatementOwner(source,compiled,anchor);
    if(selected.status!=="ready"||selected.statementIndex!==owner.statementIndex)return null;
  }
  const target = selectGeometryConstConversionTarget(source, compiled, caret, direction, owner);
  return target && target !== outsideAuthoredStatement && !("refusal" in target) ? direction : null;
};

// This is an edit proposal, not admission to write. The exact candidate still
// needs semantic, diagnostic and Rust runtime proofs.
export const proposeGeometryConstConversionHeader = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caretOffset: number,
  direction: GeometryConstConversionDirection
): GeometryConstConversionHeader | null => {
  const selected = selectGeometryConstConversionHeader(source, compiled, caretOffset, direction);
  return !selected || selected === outsideAuthoredStatement || "refusal" in selected ? null : selected;
};

export type GeometryConstConversionSemanticCandidate = {
  header: GeometryConstConversionHeader;
  proposedSource: string;
  before: LastGoodDslDocument;
  candidate: LastGoodDslDocument;
  direction: GeometryConstConversionDirection;
  proofScope: "file-root" | "module-occurrences";
  pairs: readonly { drawableId: string; valueKey: string }[];
  affectedStatementIndices: ReadonlySet<number>;
};

export type GeometryConstConversionSemanticResult =
  | { status: "candidate"; change: GeometryConstConversionSemanticCandidate }
  | { status: "rejected"; reason: "unsupported-or-stale"; ownership?: "outside-authored-statement"; detail?: RefusalDetail }
  | { status: "rejected"; reason: "candidate-unavailable" | "semantic-proof-failed"; detail?: RefusalDetail };

const exactDocument = (compiled: CompiledDslDocument | null): compiled is LastGoodDslDocument =>
  !!(compiled?.document && compiled.majorVersion === 1 && compiled.statementMap && compiled.typedDependencyGraph && compiled.sourceLexicalNamespace);

const mapHeaderRange = (range: { from: number; to: number }, edit: GeometryConstConversionHeader) => {
  if (range.to <= edit.from) return range;
  if (range.from < edit.to) return null;
  const shift = edit.newText.length - edit.expectedText.length;
  return { from: range.from + shift, to: range.to + shift };
};

const preservesStyleSelectors = (before: LastGoodDslDocument, after: LastGoodDslDocument, edit: GeometryConstConversionHeader) => {
  const sourceOf = (doc: LastGoodDslDocument): SourceSnapshot => ({
    normalizedSource: doc.spans.sourceMap.source,
    sourceRevision: doc.spans.sourceMap.sourceRevision
  });
  const oldSource = sourceOf(before), newSource = sourceOf(after);
  const keys = new Set([
    ...before.sourceLexicalNamespace!.styleSelectorsByStatementIndex.keys(),
    ...after.sourceLexicalNamespace!.styleSelectorsByStatementIndex.keys(), edit.statementIndex
  ]);
  for (const index of keys) {
    const target = index === edit.statementIndex;
    const a = authoredStyleSelectors(before, index, oldSource, target);
    const b = authoredStyleSelectors(after, index, newSource, target);
    if (!a || !b) return false;
    const mapped = a.map(row => ({ ...row, range: mapHeaderRange(row.range, edit) }));
    if (mapped.some(row => !row.range) || JSON.stringify(mapped) !== JSON.stringify(b)) return false;
  }
  return true;
};

const preservesLayerAssignments = (
  before: LastGoodDslDocument, after: LastGoodDslDocument, edit: GeometryConstConversionHeader,
  drawable: LastGoodDslDocument, constant: LastGoodDslDocument, drawableIds: readonly string[], moduleOccurrences=false
): boolean => {
  const sourceOf = (doc: LastGoodDslDocument) => ({
    normalizedSource: doc.spans.sourceMap.source,
    sourceRevision: doc.spans.sourceMap.sourceRevision
  });
  const oldSource = sourceOf(before), newSource = sourceOf(after);
  const keys = new Set([
    ...before.sourceLexicalNamespace!.layerMembershipsByStatementIndex.keys(),
    ...after.sourceLexicalNamespace!.layerMembershipsByStatementIndex.keys(), edit.statementIndex
  ]);
  const serial = (row: NonNullable<NonNullable<ReturnType<typeof authoredLayerAssignment>>["row"]>) =>
    ({ layerIdentity: row.layerIdentity, layerName: row.layerName, explicit: row.explicit });
  for (const index of keys) {
    const a = authoredLayerAssignment(before, index, oldSource), b = authoredLayerAssignment(after, index, newSource);
    if (!a || !b) return false;
    if (index === edit.statementIndex && !a.row?.explicit && !b.row?.explicit) {
      const [draw, imm] = before === drawable ? [a, b] : [b, a];
      if (!draw.row || draw.row.layerIdentity !== DEFAULT_SOURCE_LAYER_ID || draw.range || imm.row || imm.range) return false;
      continue;
    }
    if (!a.row || !b.row || a.row.sourceStatementId !== b.row.sourceStatementId ||
        JSON.stringify(serial(a.row)) !== JSON.stringify(serial(b.row))) return false;
    if (a.range || b.range) {
      const mapped = a.range && mapHeaderRange(a.range, edit);
      if (!a.range || !mapped || !b.range || !sameRange(mapped, b.range) ||
        oldSource.normalizedSource.slice(a.range.from, a.range.to) !== newSource.normalizedSource.slice(b.range.from, b.range.to)) return false;
    }
  }

  const drawRow = authoredLayerAssignment(drawable, edit.statementIndex, sourceOf(drawable))?.row;
  const drawMembership = drawable.document.sourceLayerMembershipsByElementId;
  const constMembership = constant.document.sourceLayerMembershipsByElementId;
  if (!drawRow) return false;
  const removed=new Set(drawableIds);
  for(const id of removed){
    if(constMembership?.has(id))return false;
    const row=drawMembership?.get(id);
    // The root has a direct source-membership row. Materialized Module
    // descendants get effective membership from their exact definition/caller
    // and publish through the runtime proof, not a fabricated root row.
    if(!moduleOccurrences&&!row)return false;
    if(row&&JSON.stringify(row)!==JSON.stringify(serial(drawRow)))return false;
  }
  const otherElementRows = (rows: typeof drawMembership | undefined) =>
    [...(rows ?? [])].filter(([id]) => !removed.has(id)).map(row => JSON.stringify(row)).sort();
  return JSON.stringify(otherElementRows(drawMembership)) === JSON.stringify(otherElementRows(constMembership));
};

// These compiler-owned offsets are physical locations in normalized Source,
// not an output setting. Rebase only these exact layer slots on a comparison copy.
const preservesOutputOwners = (
  before: LastGoodDslDocument, after: LastGoodDslDocument, edit: GeometryConstConversionHeader
): boolean => {
  const source = before.spans.sourceMap.source;
  const candidateSource = after.spans.sourceMap.source;
  const remap = <Output extends { layers: OutputLayerSelector[] }>(outputs: readonly Output[]): Output[] | null => {
    const mapped: Output[] = [];
    for (const output of outputs) {
      const layers: OutputLayerSelector[] = [];
      for (const layer of output.layers) {
        const span = layer.sourceSpan;
        if (!span || !Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) ||
            span.start < 0 || span.start >= span.end || span.end > source.length) return null;
        const range = mapHeaderRange({ from: span.start, to: span.end }, edit);
        if (!range || range.from < 0 || range.to > candidateSource.length ||
            source.slice(span.start, span.end) !== candidateSource.slice(range.from, range.to)) return null;
        layers.push({ ...layer, sourceSpan: { ...span, start: range.from, end: range.to } });
      }
      mapped.push({ ...output, layers });
    }
    return mapped;
  };
  const prints = remap(before.document.printOutputs);
  const svgs = remap(before.document.svgOutputs);
  return prints !== null && svgs !== null &&
    JSON.stringify([before.document.layouts, prints, svgs]) ===
    JSON.stringify([after.document.layouts, after.document.printOutputs, after.document.svgOutputs]);
};

const keepDiagnosticKeys = (
  compiled: LastGoodDslDocument, affected: ReadonlySet<number>, edit: GeometryConstConversionHeader | null,
  onAffectedError?: (diagnostic: DslDiagnostic, owner: number) => void
): string[] | null => {
  const result: string[] = [];
  const revision = compiled.spans.sourceMap.sourceRevision;
  const spanKey = (span: DslPhysicalSpan | undefined) => {
    if (!span || span.sourceRevision !== revision || !span.segments.length) return null;
    const ranges = span.segments.map(range => edit ? mapHeaderRange(range, edit) : range);
    return ranges.every(Boolean) ? ranges : null;
  };
  for (const diagnostic of [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? [])]) {
    const { physicalSpan, bindingId, elementId, navigationTarget } = diagnostic;
    const span = spanKey(physicalSpan);
    if (!span || !physicalSpan) return null;
    const owners = compiled.statements.flatMap((statement, index) =>
      physicalSpan.segments.every(seg => statement.physicalSpan.segments.some(owner =>
        owner.from <= seg.from && owner.to >= seg.to)) ? [index] : []);
    if (owners.length !== 1) return null;
    const owner = owners[0]!;
    const statement = compiled.statements[owner]!;
    const id = compiled.statementMap.statementIdByStatementIndex?.get(owner);
    if (!id) return null;
    if (diagnostic.severity === "error" && affected.has(owner)) {
      onAffectedError?.(diagnostic, owner);
      return null;
    }
    if ((diagnostic.statementIndex !== undefined && diagnostic.statementIndex !== owner) ||
        (elementId && compiled.statementMap.elementIdByStatementIndex.get(owner) !== elementId)) return null;
    let occurrence: number | undefined;
    if (bindingId) {
      const analysis = compiled.bindingAnalysis;
      if (!analysis || analysis.catalog.bindingsById.get(bindingId)?.statementIndex !== owner) return null;
      const issues = analysis.issues.filter(issue =>
        issue.bindingId === bindingId && issue.code === diagnostic.code);
      if (issues.length) {
        const matched = issues.filter(issue => {
          if (!issue.span) return false;
          const exact = exactPhysicalSpan(compiled.spans, statement, issue.span);
          return exact && JSON.stringify(exact.segments) === JSON.stringify(physicalSpan.segments);
        });
        if (matched.length !== 1) return null;
        const origin = matched[0]!.origin;
        if (origin.kind === "reference") {
          if (origin.reference.fromBindingId !== bindingId) return null;
          occurrence = origin.reference.occurrenceIndex;
        }
      }
    }
    const related = diagnostic.relatedInformation?.map(info => ({
      message: info.message, presentation: info.presentation, span: spanKey(info.physicalSpan)
    }));
    if (related?.some(info => !info.span)) return null;
    const navigation = navigationTarget?.kind === "sourceSpan"
      ? { kind: navigationTarget.kind, span: spanKey(navigationTarget.physicalSpan) }
      : navigationTarget;
    if (navigation?.kind === "sourceSpan" && !navigation.span) return null;
    const stable: Partial<DslDiagnostic> = {
      code: diagnostic.code, severity: diagnostic.severity, presentation: diagnostic.presentation,
      message: diagnostic.message, bindingId, elementId, propertyKey: diagnostic.propertyKey,
      expectedType: diagnostic.expectedType, actualType: diagnostic.actualType, exactSpanOnly: diagnostic.exactSpanOnly
    };
    result.push(JSON.stringify([id, span, stable, occurrence, related, navigation]));
  }
  return result.sort();
};

const closure = (compiled: LastGoodDslDocument, start: number) => {
  const graph = compiled.typedDependencyGraph!;
  // Only consumers of the converted declaration are affected. Include their
  // prerequisites, without then treating unrelated sibling users as consumers.
  const expand = (roots: ReadonlySet<number>, outward: boolean) => {
    const adjacency = new Map<number, Set<number>>();
    for (const edge of graph.edges) {
      const a = outward ? edge.to.statementIndex : edge.from.statementIndex;
      const b = outward ? edge.from.statementIndex : edge.to.statementIndex;
      if (a === b) continue;
      const neighbors = adjacency.get(a) ?? new Set<number>();
      neighbors.add(b);
      adjacency.set(a, neighbors);
    }
    const visited = new Set(roots);
    for (const owner of visited) for (const next of adjacency.get(owner) ?? []) visited.add(next);
    return visited;
  };
  return expand(expand(new Set([start]), true), false);
};

type GeometryConstPair = { drawableId: string; valueKey: string };
const geometryConstPairIndex=(pairs:readonly GeometryConstPair[])=>{
  const byDrawable=new Map(pairs.map(pair=>[pair.drawableId,pair]));
  const byValue=new Map(pairs.map(pair=>[pair.valueKey,pair]));
  return {byDrawable,byValue,endpoint:(ep:TypedDependencyEndpoint)=>{
    if(ep.kind==="element")return byDrawable.get(ep.id);
    if(ep.kind==="geometry-value")return byValue.get(ep.id);
    if(ep.kind==="geometry-stage"&&ep.occurrenceIndex===undefined&&ep.stagePath.length===1&&
       (ep.stagePath[0]==="base"||ep.stagePath[0]==="final"))return byDrawable.get(ep.ownerId);
    return undefined;
  }};
};

const graphKeys = (
  compiled: LastGoodDslDocument, target: number, pairs: readonly GeometryConstPair[], affected: ReadonlySet<number>,
  onRefusal?: (cause: "transformation" | TypedDependencyEdge) => void, moduleOccurrences=false
): string[] | null => {
  const graph = compiled.typedDependencyGraph!;
  if (graph.transformationPlans.some(plan => pairs.some(pair=>plan.ownerIds.includes(pair.drawableId)))) {
    onRefusal?.("transformation");
    return null;
  }
  if (graph.cycles.some(cycle => cycle.statementIndices.some(i => affected.has(i)))) return null;
  const pairIndex=geometryConstPairIndex(pairs);
  const owner=(ep:TypedDependencyEndpoint)=>{
    const pair=pairIndex.endpoint(ep);
    return moduleOccurrences||ep.statementIndex===target?pair:undefined;
  };
  // A reflected input is a distinct scalar declaration slot, not the
  // converted drawable/value itself. Only a compiler-proven authored
  // argument of this exact owner may retain its binding identity.
  const inputBindings=new Set<string>();
  const statementId=compiled.statementMap.statementIdByStatementIndex?.get(target);
  if(statementId)for(const site of compiled.numericConstructionInputReferences?.values()??[]){
    if(site.ownerStatementIndex!==target)continue;
    const meta=constructionInputMetadata(compiled.statements[target],site.argument);
    if(meta.kind!=="number"||!meta.authored||meta.authored.source!==site.authoredSource)continue;
    const id=numericConstructionInputBindingIdFor(statementId,meta.parameterKey);
    if(compiled.bindingAnalysis?.catalog.bindingsById.get(id)?.statementIndex===target)inputBindings.add(id);
  }
  const result: string[] = [];
  for (const e of graph.edges) {
    if (e.reason && (affected.has(e.from.statementIndex)||owner(e.from)||owner(e.to))) {
      onRefusal?.(e);
      return null;
    }
    const ownFrom = owner(e.from);
    const ownTo = owner(e.to);
    if (ownFrom && ownFrom===ownTo && !e.activation && e.kind === "geometry" && !e.reason) continue;
    const unpaired=(ep:TypedDependencyEndpoint,pair:GeometryConstPair|undefined)=>
      !pair&&(!moduleOccurrences&&ep.statementIndex===target&&!(ep.kind==="binding"&&inputBindings.has(ep.id))||
        ep.kind==="geometry-stage"&&pairIndex.byDrawable.has(ep.ownerId));
    if (unpaired(e.from,ownFrom)||unpaired(e.to,ownTo)) return null;
    if (ownTo && e.to.kind === "geometry-stage" && e.to.stagePath[0] !== "final") return null;
    const key=(ep:TypedDependencyEndpoint,pair:GeometryConstPair|undefined)=>pair?["target",pair.valueKey]:ep;
    result.push(JSON.stringify([e.kind,key(e.from,ownFrom),key(e.to,ownTo),
      e.reason,e.requiredness,e.activation]));
  }
  return result.sort();
};

// Recipe ownership, branch, predecessor and output stages remain exact.
// Only the final *argument* value of an already-paired occurrence can change
// its representation from a drawable stage to an immutable geometry value.
const conversionTransformationKeys=(doc:LastGoodDslDocument,pairs:readonly GeometryConstPair[])=>{
  const {byDrawable,byValue}=geometryConstPairIndex(pairs);
  const keys:string[]=[];
  for(const plan of doc.typedDependencyGraph!.transformationPlans){
    const {argumentDependencies,geometryValuePrerequisites,...invariants}=plan;
    const argumentsRetained=[],valuesRetained=[],converted=new Set<string>();
    for(const argument of argumentDependencies){
      const pair=byDrawable.get(argument.ownerId);
      if(!pair){argumentsRetained.push(argument);continue;}
      if(argument.occurrenceIndex!==undefined||argument.stagePath.length!==1||argument.stagePath[0]!=="final")return null;
      converted.add(pair.valueKey);
    }
    for(const value of geometryValuePrerequisites??[]){
      const key=geometryValueOccurrenceKey(value);
      if(byValue.has(key))converted.add(key);else valuesRetained.push(value);
    }
    keys.push(JSON.stringify([invariants,argumentsRetained,valuesRetained,[...converted].sort()]));
  }
  return keys;
};
const preservesConversionTransformations=(before:LastGoodDslDocument,after:LastGoodDslDocument,pairs:readonly GeometryConstPair[])=>{
  const left=conversionTransformationKeys(before,pairs),right=conversionTransformationKeys(after,pairs);
  return !!left&&!!right&&JSON.stringify(left)===JSON.stringify(right);
};

const conversionReferenceKeys=(
  doc:LastGoodDslDocument,edit:GeometryConstConversionHeader,pairs:readonly GeometryConstPair[],
  map:boolean,omissions:ReadonlySet<string>=new Set()
)=>{
  const refs:string[]=[];
  const drawableIds=new Set(pairs.map(pair=>pair.drawableId));
  for(const ref of createDslSemanticOccurrenceIndex(doc,doc.bindingAnalysis).occurrences){
    if(ref.kind==="reference"&&omissions.has(`${ref.from}:${ref.to}`))continue;
    const isTarget=(ref.identity.kind==="element"&&drawableIds.has(ref.identity.elementId))||
      (ref.identity.kind==="module"&&ref.identity.target.kind==="moduleSource"&&ref.identity.target.statementId===edit.statementId);
    if(isTarget&&ref.kind==="declaration")continue;
    const range=map?mapHeaderRange(ref,edit):ref;
    if(!range)return null;
    refs.push(JSON.stringify([range.from,range.to,ref.kind,isTarget?"target":dslSemanticIdentityKey(ref.identity)]));
  }
  return refs.sort();
};

const moduleAffectedIndices=(doc:LastGoodDslDocument,index:number,pairs:readonly GeometryConstPair[])=>{
  const graph=doc.typedDependencyGraph!;
  const connected=new Set<string>();
  const pairIndex=geometryConstPairIndex(pairs);
  const readers=new Map<string,string[]>();
  for(const {from,to} of graph.edges){
    for(const endpoint of [from,to])if(pairIndex.endpoint(endpoint))connected.add(typedDependencyEndpointId(endpoint));
    if(from.kind==="module-occurrence")continue;
    const key=typedDependencyEndpointId(to);
    const list=readers.get(key)??[];
    list.push(typedDependencyEndpointId(from));readers.set(key,list);
  }
  // Expand exact readers, not every authored statement with the same
  // materialized execution-unit index. Module occurrence aggregation itself
  // is not a geometry reader.
  for(const id of connected)for(const reader of readers.get(id)??[])connected.add(reader);
  const out=new Set<number>([index]);
  for(const edge of graph.edges)for(const ep of [edge.from,edge.to]){
    if(!connected.has(typedDependencyEndpointId(ep)))continue;
    const id=ep.kind==="geometry-stage"?ep.ownerId:ep.kind==="element"?ep.id:undefined;
    const owner=id&&sourceOwnerForRuntimeElementId(doc,id);
    if(owner&&(!owner.sourceDocumentId||owner.sourceDocumentId===doc.moduleRuntimeContext?.rootDocumentId))out.add(owner.sourceStatementIndex);
    else if(ep.kind==="geometry-value"){
      const row=doc.geometryValueProgram?.find(value=>geometryValueOccurrenceKey(value.occurrence)===ep.id);
      if(row)out.add(row.sourceStatementIndex);
    }else out.add(ep.statementIndex);
  }
  return out;
};

const preservesSavedGraph = (before: LastGoodDslDocument, after: LastGoodDslDocument) => {
  const oldGraph = before.moduleRuntimeContext?.graph;
  const graph = after.moduleRuntimeContext?.graph;
  if (!oldGraph || !graph) return oldGraph === graph;
  if (!oldGraph.valid || !graph.valid || oldGraph.rootDocumentId !== graph.rootDocumentId ||
      oldGraph.nodes.size !== graph.nodes.size || oldGraph.edges.length !== graph.edges.length) return false;
  for (const [id, node] of oldGraph.nodes) {
    if (id !== oldGraph.rootDocumentId && graph.nodes.get(id) !== node) return false;
  }
  const catalogKeys = (current: typeof graph) => {
    const root = current.nodes.get(current.rootDocumentId);
    if (!root?.publicApi.valid) return null;
    return [...root.publicApi.publicEntriesByName].map(([name, entry]) => JSON.stringify([
      name, entry.family, entry.identity, entry.reExportPath.map(location => location.source.documentId)
    ])).sort();
  };
  const oldKeys = catalogKeys(oldGraph), keys = catalogKeys(graph);
  return oldKeys !== null && keys !== null && JSON.stringify(oldKeys) === JSON.stringify(keys);
};

const detailForLayoutOrigin = (
  source: SourceSnapshot, before: LastGoodDslDocument, edit: GeometryConstConversionHeader,
  failedCandidate: CompiledDslDocument
): RefusalDetail | undefined => {
  const authored = before.statements[edit.statementIndex];
  const id = before.statementMap.elementIdByStatementIndex.get(edit.statementIndex);
  if (authored?.kind !== "element" || !id) return;
  const lookup = before.statementMap.statementIndexByStatementId;
  const places = before.document.layouts.flatMap(layout => layout.placements.flatMap(place => {
    if (place.origin?.kind !== "point" || place.origin.pointId !== id) return [];
    const index = lookup?.get(place.id);
    const statement = index === undefined ? undefined : before.statements[index];
    if (statement?.kind !== "place" || statement.sourceRevision !== source.sourceRevision) return [];
    const range = oneRange(statement.payloadPhysicalSpans?.origin, source);
    const spelling = range && source.normalizedSource.slice(range.from, range.to);
    if (!range || !spelling || !failedCandidate.diagnostics.some(diagnostic =>
      diagnostic.code === "place-origin-not-point" && diagnostic.line === statement.line &&
      diagnostic.presentation?.parameters?.reference === spelling)) return [];
    const location = sourceEvidence(source, before, index!, range);
    return location ? [location] : [];
  })).sort((a,b) => a.range.from - b.range.from);
  return places.length ? { kind: "layout-origin", name: authored.name, location: places[0] } : undefined;
};

const detailForDrawableDependency = (
  source: SourceSnapshot, before: LastGoodDslDocument, edit: GeometryConstConversionHeader,
  failedCandidate: CompiledDslDocument
): RefusalDetail | undefined => {
  const authored = before.statements[edit.statementIndex];
  const analysis = before.moduleSemanticAnalysis ?? before.sourceSemanticAnalysis;
  if (authored?.kind !== "element" || !analysis) return;
  for (const [index, statement] of before.statements.entries()) {
    if (statement.kind !== "element" || !statement.name || index === edit.statementIndex) continue;
    const id = before.statementMap.statementIdByStatementIndex?.get(index);
    if (!id) continue;
    const sites = [...(analysis.rootElementScalarExpressionsByStatementId.get(id) ?? []),
      ...(analysis.rootOptionalTextHolesByStatementId?.get(id) ?? [])];
    for (const site of sites) {
      for (const use of site.expression.geometryProperties) {
        const target = use.target;
        if (use.resolution !== "resolved" || target?.kind !== "sourceGeometryProperty" ||
            target.statementId !== edit.statementId || target.statementIndex !== edit.statementIndex ||
            !use.property.startsWith("style.")) continue;
        const range = oneRange(exactPhysicalSpan(before.spans, statement, use.elementNameSpan), source);
        const mapped = range && mapHeaderRange(range, edit);
        if (!range || !mapped || !failedCandidate.diagnostics.some(diagnostic =>
          (diagnostic.code === "geometry-property-invalid" || diagnostic.code === "text-template-hole-invalid" ||
            diagnostic.code === "numeric-binding-unresolved") &&
          diagnostic.physicalSpan?.sourceRevision === failedCandidate.spans.sourceMap.sourceRevision &&
          diagnostic.physicalSpan.segments.length === 1 && sameRange(diagnostic.physicalSpan.segments[0]!, mapped)
        )) continue;
        const location = sourceEvidence(source, before, index, range);
        const stagePath = target.stagePath;
        if (!stagePath) continue;
        const consumerId = before.statementMap.elementIdByStatementIndex.get(index);
        const targetId = before.statementMap.elementIdByStatementIndex.get(edit.statementIndex);
        if (!location || !consumerId || !targetId || !before.typedDependencyGraph?.edges.some(edge =>
          edge.kind === "geometry-property" && edge.from.kind === "element" &&
          edge.from.id === consumerId && edge.from.statementIndex === index &&
          edge.to.kind === "geometry-stage" && edge.to.ownerId === targetId && edge.to.statementIndex === edit.statementIndex &&
          edge.to.stagePath.length === stagePath.length &&
          edge.to.stagePath.every((stage, slot) => stage === stagePath[slot]))) continue;
        return { kind: "drawable-dependency", name: authored.name, consumer: statement.name, location };
      }
    }
  }
};

const detailForUnresolvedReference = (
  source: SourceSnapshot, before: LastGoodDslDocument, edit: GeometryConstConversionHeader,
  cause: { diagnostic: DslDiagnostic; owner: number } | TypedDependencyEdge
): RefusalDetail | undefined => {
  const name = before.statements[edit.statementIndex]?.name;
  if (!name) return;
  const found = "diagnostic" in cause ? [cause] : (() => {
    if (cause.reason !== "missing" || cause.from.kind !== "binding" || cause.to.kind !== "missing" || !cause.span) return [];
    const owner = cause.from.statementIndex;
    const missingName = cause.to.name;
    const statement = before.statements[owner];
    if (!statement) return [];
    const location = oneRange(exactPhysicalSpan(before.spans, statement, cause.span), source);
    if (!location) return [];
    return (before.bindingIssueDiagnostics ?? []).flatMap(diagnostic => {
      const exact = oneRange(diagnostic.physicalSpan, source);
      return diagnostic.bindingId === cause.from.id && diagnostic.presentation?.parameters?.referencedName === missingName &&
          exact && sameRange(exact, location) ? [{ diagnostic, owner }] : [];
    });
  })();
  if (found.length !== 1) return;
  const { diagnostic, owner } = found[0]!;
  if (diagnostic.severity !== "error" || diagnostic.code !== "undefined-binding" || !diagnostic.bindingId) return;
  const binding = before.bindingAnalysis?.catalog.bindingsById.get(diagnostic.bindingId);
  const range = oneRange(diagnostic.physicalSpan, source);
  const spelling = diagnostic.presentation?.parameters?.referencedName;
  if (binding?.statementIndex !== owner || !range || typeof spelling !== "string") return;
  const location = sourceEvidence(source, before, owner, range);
  if (location?.expectedText !== spelling) return;
  return { kind: "unresolved-reference", name, reference: spelling, location };
};

const detailForExport = (before: LastGoodDslDocument, edit: GeometryConstConversionHeader): RefusalDetail | undefined => {
  const analysis = before.moduleSemanticAnalysis ?? before.sourceSemanticAnalysis;
  const target = before.statements[edit.statementIndex];
  if (!target || !analysis) return;
  return analysis.definitions.some(definition => {
    if (definition.documentId !== analysis.documentId ||
        before.statementMap.statementIdByStatementIndex?.get(definition.statementIndex) !== definition.statementId) return false;
    return definition.sourceExportEntries?.some(entry =>
      entry.targetStatementIndex === edit.statementIndex && entry.targetStatementId === edit.statementId &&
      before.statementMap.statementIdByStatementIndex?.get(entry.blockStatementIndex) === entry.blockStatementId);
  }) ? { kind: "exported-target" } : undefined;
};

const detailForTransformation = (
  source: SourceSnapshot,
  before: LastGoodDslDocument,
  edit: GeometryConstConversionHeader,
  failedCandidate?: CompiledDslDocument
): RefusalDetail | undefined => {
  const authored = before.statements[edit.statementIndex];
  if (authored?.kind !== "element" ||
      before.statementMap.statementIdByStatementIndex?.get(edit.statementIndex) !== edit.statementId) return;
  const id = before.statementMap.elementIdByStatementIndex.get(edit.statementIndex);
  if (!id) return;
  const seen = new Set<number>();
  const locations = before.typedDependencyGraph?.transformationPlans.flatMap(plan => {
    const index = plan.statementIndex;
    if (!plan.ownerIds.includes(id) || seen.has(index)) return [];
    const statement = before.statements[index];
    if (statement?.kind !== "transformation" ||
        before.statementMap.statementIdByStatementIndex?.get(index) !== plan.recipeId) return [];
    const physical = statement.physicalSpan;
    if (physical.sourceRevision !== source.sourceRevision) return [];
    const token = oneRange(statement.keywordPhysicalSpan, source);
    const location = token && sourceEvidence(source, before, index, token);
    if (!location || location.expectedText !== statement.construction) return [];
    if (failedCandidate) {
      const fragments = physical.segments.map(fragment => mapHeaderRange(fragment, edit));
      if (fragments.some(fragment => !fragment) || !failedCandidate.diagnostics.some(diagnostic => {
        const span = diagnostic.physicalSpan;
        const target = span?.segments.length === 1 ? span.segments[0] : undefined;
        return diagnostic.code === "unresolved-transformation-target" &&
          diagnostic.presentation?.parameters?.target === authored.name && target &&
          span?.sourceRevision === failedCandidate.spans.sourceMap.sourceRevision &&
          fragments.some(fragment => fragment && fragment.from <= target.from && target.to <= fragment.to);
      })) return [];
    }
    seen.add(index);
    return [{ operation: statement.construction, ...location }];
  }).sort((a,b) => a.range.from - b.range.from);
  return locations?.length ? { kind: "transformation", name: authored.name, locations } : undefined;
};

const rejected = <T extends "unsupported-or-stale" | "candidate-unavailable" | "semantic-proof-failed">(
  reason: T, detail?: RefusalDetail
): { status: "rejected"; reason: T; detail?: RefusalDetail } =>
  detail ? { status: "rejected", reason, detail } : { status: "rejected", reason };

/** Proves the compiler boundary only. The caller must still obtain the
 * independent Rust geometry/error proof against both artifacts before editing. */
export const verifyGeometryConstConversionSemantics = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caretOffset: number,
  direction: GeometryConstConversionDirection,
  anchorOffset=caretOffset
): GeometryConstConversionSemanticResult => {
  const edit = selectGeometryConstConversionHeader(source, compiled, caretOffset, direction);
  if (!edit || !exactDocument(compiled)) return { status: "rejected", reason: "unsupported-or-stale" };
  if (edit === outsideAuthoredStatement) return {
    status: "rejected", reason: "unsupported-or-stale", ownership: "outside-authored-statement"
  };
  if ("refusal" in edit) return rejected("unsupported-or-stale", edit.refusal);
  if(anchorOffset!==caretOffset){
    const anchor=conversionStatementOwner(source,compiled,anchorOffset);
    if(anchor.status!=="ready"||anchor.statementIndex!==edit.statementIndex)return {status:"rejected",reason:"unsupported-or-stale"};
  }
  const proposedSource = source.normalizedSource.slice(0, edit.from) + edit.newText +
    source.normalizedSource.slice(edit.to);
  const revision = source.sourceRevision + 1;
  const ids = compiled.statementMap.statementIdByStatementIndex;
  if (!Number.isSafeInteger(revision) || !ids ||
    (!compiled.moduleRuntimeContext && compiled.statements.some(s => s.kind === "import" || s.kind === "fileReExport"))) {
    return { status: "rejected", reason: "candidate-unavailable" };
  }
  const after=compileAuthoredSourceOperationCandidate(proposedSource,compiled,
    (from,to)=>mapHeaderRange({from,to},edit));
  if (!exactDocument(after) || after.spans.sourceMap.sourceRevision !== revision ||
      after.spans.sourceMap.source !== proposedSource ||
      after.statements.length !== compiled.statements.length ||
      [...ids].some(([i, id]) => after.statementMap.statementIdByStatementIndex?.get(i) !== id)) {
    return rejected("candidate-unavailable", direction === "to-const" && after &&
      after.spans.sourceMap.sourceRevision === revision && after.spans.sourceMap.source === proposedSource
      ? detailForTransformation(source, compiled, edit, after) ??
        detailForLayoutOrigin(source, compiled, edit, after) ??
        detailForDrawableDependency(source, compiled, edit, after)
      : undefined);
  }
  const reject = rejected("semantic-proof-failed");
  if (!preservesSavedGraph(compiled, after)) return reject;
  if (!preservesOutputOwners(compiled, after, edit)) return reject;
  if (!preservesGeometrySetSelections(compiled.sourceLexicalNamespace, after.sourceLexicalNamespace)) return reject;
  if (!preservesStyleSelectors(compiled, after, edit)) return reject;
  const index = edit.statementIndex;
  const drawable = direction === "to-const" ? compiled : after;
  const constant = direction === "to-const" ? after : compiled;
  if(!drawable.statementMap.elementIdByStatementIndex.has(index)){
    const pairs=pairModuleGeometryConstOccurrences(drawable,constant,edit);
    if(!pairs||compiled.diagnostics.length||after.diagnostics.length)
      return rejected("semantic-proof-failed",detailForExport(compiled,edit));
    const counterpart=proposeGeometryConstConversionHeader(
      {normalizedSource:proposedSource,sourceRevision:revision},after,edit.from,
      direction==="to-const"?"to-drawable":"to-const");
    if(!counterpart||counterpart.statementId!==edit.statementId||counterpart.construction!==edit.construction)return reject;
    const affected=new Set([...moduleAffectedIndices(compiled,index,pairs),...moduleAffectedIndices(after,index,pairs)]);
    const oldGraph=graphKeys(compiled,index,pairs,affected,undefined,true);
    const newGraph=graphKeys(after,index,pairs,affected,undefined,true);
    const oldRefs=conversionReferenceKeys(compiled,edit,pairs,true);
    const newRefs=conversionReferenceKeys(after,edit,pairs,false);
    if(!oldGraph||!newGraph||JSON.stringify(oldGraph)!==JSON.stringify(newGraph)||
       !oldRefs||!newRefs||JSON.stringify(oldRefs)!==JSON.stringify(newRefs)||
       !preservesLayerAssignments(compiled,after,edit,drawable,constant,pairs.map(pair=>pair.drawableId),true)||
       !preservesConversionTransformations(compiled,after,pairs)||
       JSON.stringify(compiled.typedDependencyGraph!.cycles)!==JSON.stringify(after.typedDependencyGraph!.cycles))return reject;
    return {status:"candidate",change:{header:edit,proposedSource,before:compiled,candidate:after,direction,
      proofScope:"module-occurrences",pairs,affectedStatementIndices:affected}};
  }
  const drawableId = drawable.statementMap.elementIdByStatementIndex.get(index);
  const immutable = constant.geometryValueProgram?.filter(entry => entry.sourceStatementId === edit.statementId);
  if (!drawableId || immutable?.length !== 1 || immutable[0]!.occurrence.instancePath.length ||
    constant.statementMap.elementIdByStatementIndex.has(index)) {
    return rejected("semantic-proof-failed", detailForExport(compiled, edit));
  }
  if (!preservesLayerAssignments(compiled, after, edit, drawable, constant, [drawableId])) return reject;
  const valueKey = geometryValueOccurrenceKey(immutable[0]!.occurrence);
  const counterpart = proposeGeometryConstConversionHeader(
    { normalizedSource: proposedSource, sourceRevision: revision }, after,
    edit.from, direction === "to-const" ? "to-drawable" : "to-const"
  );
  if (!counterpart || counterpart.statementId !== edit.statementId || counterpart.construction !== edit.construction) return reject;
  const affected = new Set([...closure(compiled, index), ...closure(after, index)]);
  let firstGraphRefusal: "transformation" | TypedDependencyEdge | undefined;
  const pairs=[{drawableId,valueKey}];
  const beforeGraph = graphKeys(compiled, index, pairs, affected, cause => { firstGraphRefusal = cause; });
  const afterGraph = graphKeys(after, index, pairs, affected);
  if (!beforeGraph || !afterGraph || JSON.stringify(beforeGraph) !== JSON.stringify(afterGraph)) {
    if (beforeGraph || !firstGraphRefusal) return reject;
    return rejected("semantic-proof-failed", firstGraphRefusal === "transformation"
      ? direction === "to-const" ? detailForTransformation(source, compiled, edit) : undefined
      : detailForUnresolvedReference(source, compiled, edit, firstGraphRefusal));
  }
  if(!preservesConversionTransformations(compiled,after,pairs))return reject;
  let firstAffectedDiagnostic: { diagnostic: DslDiagnostic; owner: number } | undefined;
  const beforeDiagnostics = keepDiagnosticKeys(compiled, affected, edit, (diagnostic, owner) => {
    firstAffectedDiagnostic = { diagnostic, owner };
  });
  const afterDiagnostics = keepDiagnosticKeys(after, affected, null);
  if (!beforeDiagnostics || !afterDiagnostics || JSON.stringify(beforeDiagnostics) !== JSON.stringify(afterDiagnostics)) {
    return rejected("semantic-proof-failed", !beforeDiagnostics && firstAffectedDiagnostic
      ? detailForUnresolvedReference(source, compiled, edit, firstAffectedDiagnostic)
      : undefined);
  }

  // The existing drawable occurrence index does not emit polyline point
  // array slots. Prove the same ordered point owners using the compiler's
  // drawable points and immutable program, then reconcile only those omitted
  // const references inside this exact initializer. Never ignore consumers.
  const polylineOmissions = new Set<string>();
  const drawableElement = drawable.document.elements.find(element => element.id === drawableId);
  const program = immutable[0]!.construction;
  if (drawableElement?.type === "polyline" && program.kind === "polyline") {
    const owner = constant.statements[index];
    const initial = owner?.payloadPhysicalSpans?.initializer?.segments;
    const constantReferences = createDslSemanticOccurrenceIndex(constant, constant.bindingAnalysis).occurrences
      .filter(ref => ref.kind === "reference" && initial?.some(segment => ref.from >= segment.from && ref.to <= segment.to));
    const drawableOwner = drawable.statements[index];
    const points = drawableOwner?.payloadPhysicalSpans?.points?.segments;
    const drawableReferences = createDslSemanticOccurrenceIndex(drawable, drawable.bindingAnalysis).occurrences
      .filter(ref => ref.kind === "reference" && points?.some(segment => ref.from >= segment.from && ref.to <= segment.to));
    if (points?.length && !drawableReferences.length && program.points.length === drawableElement.points.length) {
      const references: string[] = [];
      for (const [slot, point] of drawableElement.points.entries()) {
        const counterpart = program.points[slot];
        if (point.mode === "reference" && counterpart?.kind === "target" &&
          "statementId" in counterpart.target && counterpart.target.statementId === point.pointId &&
          counterpart.target.stagePath?.length === 1 && counterpart.target.stagePath[0] === "final") references.push(point.pointId);
        else if (point.mode !== "coordinate" || counterpart?.kind !== "coordinate") return reject;
      }
      if (references.length === constantReferences.length && references.every((id, slot) => {
        const reference = constantReferences[slot];
        return reference?.identity.kind === "element" && reference.identity.elementId === id;
      })) {
        for (const ref of constantReferences) polylineOmissions.add(`${ref.from}:${ref.to}`);
      }
    }
  }
  const beforeRefs=conversionReferenceKeys(compiled,edit,pairs,true,compiled===constant?polylineOmissions:undefined);
  const afterRefs=conversionReferenceKeys(after,edit,pairs,false,after===constant?polylineOmissions:undefined);
  if (!beforeRefs || !afterRefs || JSON.stringify(beforeRefs) !== JSON.stringify(afterRefs)) return reject;
  return { status: "candidate", change: {
    header: edit, proposedSource, before: compiled, candidate: after, direction, proofScope: "file-root", pairs: [{ drawableId, valueKey }], affectedStatementIndices: affected
  } };
};
