import type { LastGoodDslDocument } from "../document/canonicalDocument";
import { compileSourceSemanticRenameCandidate } from "../document/sourceSemanticRenameCandidate";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { TypedDependencyEdge } from "../scalars/typedDependencyGraph";
import { parseDslCallStatement } from "./dslCallParser";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { compileDslDocument, type CompiledDslDocument } from "./dslDocument";
import { queryDslAuthoredStatementAtCaret } from "./dslNavigationQuery";
import { parseDslSourceReference } from "./dslReferenceTokens";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget, ModuleGeometryReferenceSite, ModuleScalarExpressionSite } from "./moduleSemanticTypes";

export type CoordinateOffsetDirection = "to-offset" | "to-coordinate";
type Axis = "x" | "y";
type PointStatement = Extract<DslStatement, { kind: "element" }>;
export type CoordinateOffsetEdit = { from: number; to: number; expectedText: string; newText: string };
type PointBase = { index: number | null; key: string; spelling: string };
type Term = { sign: "+" | "-"; text: string; wrapped: boolean; syntax: ScalarExpressionAst | null; identities: readonly string[] };
type Argument = { key: DslSpan; value: DslSpan };
type PointCall = {
  construction: "coordinate" | "offset"; nameSpan: DslSpan; args: Map<string, Argument>;
  logical: string; statement: PointStatement; index: number; id: string;
  scalar: readonly ModuleScalarExpressionSite[];
  geometry: readonly ModuleGeometryReferenceSite[];
};

export type CoordinateOffsetConversionPlan = {
  before: LastGoodDslDocument; candidate: LastGoodDslDocument;
  statementIndex: number; statementId: string; edits: readonly CoordinateOffsetEdit[];
  affectedStatementIndices: ReadonlySet<number>;
};
export type CoordinateOffsetProposal = { status: "planned"; plan: CoordinateOffsetConversionPlan }
  | { status: "not-relative-coordinate" }
  | { status: "rejected"; reason: "stale" | "unsupported" | "proof" };

const reject = (reason: Extract<CoordinateOffsetProposal, { status: "rejected" }>["reason"]) =>
  ({ status: "rejected", reason } as const);
const inside = (outer: DslSpan, inner: DslSpan) => inner.start >= outer.start && inner.end <= outer.end;
const equalSpans = (left: DslSpan, right: DslSpan) => left.start === right.start && left.end === right.end;
const stage = (path?: readonly string[]) => path ?? ["final"];
const comparable = (value: unknown): string => JSON.stringify(value, (key, item) => {
  // Expression token positions move; the resolved owners, slot keys, and AST
  // node roles are retained. Physical splice coverage is proved separately.
  if (key === "span" || key.endsWith("Span") || key === "occurrenceRange") return undefined;
  if (typeof item === "number" && Object.is(item, -0)) return { negativeZero: true };
  if (item instanceof Map) return [...item];
  return item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item;
});
const unwrap = (ast: ScalarExpressionAst): ScalarExpressionAst => ast.kind === "group" ? unwrap(ast.expression) : ast;

const expression = (call: PointCall, key: string) => {
  const arg = call.args.get(key);
  if (!arg) return null;
  const r = parseScalarExpression(call.logical, arg.value, { allowOpaqueNamedCalls: true });
  return r.ast && !r.diagnostics.length ? r.ast : null;
};

const functionCall = (compiled: LastGoodDslDocument, index: number): PointCall | null => {
  const statement = compiled.statements[index];
  const id = compiled.statementMap.statementIdByStatementIndex?.get(index);
  const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)?.logicalText;
  if (!id || !logical || statement.kind !== "element" || statement.category !== "point" || !statement.name ||
      statement.extractPart || statement.opensBlock) return null;
  const begin = statement.keywordSpan.start;
  const parsed = parseDslCallStatement(logical.slice(begin));
  const call = parsed.statement;
  if (!call || parsed.diagnostics.length || !call.constructionSpan ||
      (call.construction !== "coordinate" && call.construction !== "offset")) return null;
  const adjust = ({ start, end }: DslSpan) => ({ start: start + begin, end: end + begin });
  const args = new Map<string, Argument>();
  for (const arg of call.args) {
    if (!arg.key || !arg.keySpan || args.has(arg.key)) return null;
    args.set(arg.key, { key: adjust(arg.keySpan), value: adjust(arg.valueSpan) });
  }
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const body = analysis?.definitions.flatMap(definition => definition.bodyStatements).find(member => member.statementId === id);
  return {
    construction: call.construction, nameSpan: adjust(call.constructionSpan), args, logical, statement, index, id,
    scalar: body?.scalarExpressions ?? analysis?.rootElementScalarExpressionsByStatementId.get(id) ?? [],
    geometry: body?.geometryReferences ?? analysis?.rootGeometryReferencesByStatementId.get(id) ?? []
  };
};

type SourceTarget = ModuleGeometryPropertySourceTarget | ModuleGeometrySourceTarget;
const geometryKey = (target: SourceTarget): { key: string; index: number | null } | null => {
  const slot = "pointKey" in target ? target.pointKey ?? null : null;
  const path = "stagePath" in target ? stage(target.stagePath) : stage();
  switch (target.kind) {
    case "sourceGeometryProperty": case "sourceGeometry":
      if (target.category !== "point" && !slot) return null;
      return { index: target.statementIndex, key: comparable(["source", target.identity ?? target.statementId, slot, path]) };
    case "parameterProperty": case "parameter":
      if (target.geometryKind !== "point" && !slot) return null;
      return { index: null, key: comparable(["parameter", target.definitionIdentity ?? target.definitionStatementId, target.parameterIndex, slot, path]) };
    case "geometryValueProperty": case "geometryValue":
      if (target.declaredInterfaceType !== "point" && !slot) return null;
      return { index: target.statementIndex, key: comparable(["value", target.identity ?? target.statementId, target.ownerModuleDefinitionStatementId ?? null, slot, path]) };
    case "deferredModuleExportProperty": case "deferredModuleExport":
      return target.instanceIdentity && target.exportedIdentity
        ? { index: target.instanceStatementIndex, key: comparable(["export", target.instanceIdentity, target.exportedIdentity, slot, path]) } : null;
    case "forGroupOccurrenceProperty": case "forGroupOccurrence":
      return target.index
        ? { index: target.statementIndex, key: comparable(["iteration", target.identity ?? target.statementId, comparable(target.index), slot, path]) } : null;
    case "geometryCollectionIndexProperty": case "collectionIndex":
      return { index: null, key: comparable(["collection", target.collectionValueId,
        "ast" in target.index ? target.index.ast : target.index, slot, path]) };
    default: return null;
  }
};

const pointBaseOfAxis = (call: PointCall, key: Axis, left: ScalarExpressionAst): PointBase | null => {
  if (left.kind !== "geometryProperty") return null;
  const matches = call.scalar.filter(site => site.parameterKey === key).flatMap(site =>
    site.expression.geometryProperties.filter(property => equalSpans(property.span, left.span)));
  const property = matches[0];
  if (matches.length !== 1 || !property?.target || (property.resolution !== "resolved" && property.resolution !== "deferred") ||
      property.type?.kind !== "number") return null;
  const target = geometryKey(property.target);
  const written = call.logical.slice(left.span.start, left.span.end);
  if (!target || !written.endsWith("." + key)) return null;
  let spelling = written.slice(0, -2);
  const pointKey = "pointKey" in property.target ? property.target.pointKey : undefined;
  if (pointKey === "start" || pointKey === "end" || pointKey === "center") {
    if (!spelling.endsWith("." + pointKey + "Point")) return null;
    spelling = spelling.slice(0, -"Point".length);
  } else if (pointKey) return null;
  return parseDslSourceReference(spelling).kind === "valid" ? { ...target, spelling } : null;
};

const termIdentities = (call: PointCall, key: string, span: DslSpan) => {
  const sites = call.scalar.filter(site => site.parameterKey === key);
  if (sites.length > 1) return null;
  const site = sites[0];
  if (!site) return [];
  const typed = site.expression;
  if (typed.type?.kind !== "number" || typed.localArgumentOccurrences?.size) return null;
  const references = [...typed.references, ...typed.geometryProperties].filter(reference => inside(span, reference.span));
  if (references.some(reference => !reference.target || !["resolved", "deferred"].includes(reference.resolution))) return null;
  return references.map(reference => comparable(reference.target)).sort();
};

const termFor = (call: PointCall, key: string, ast: ScalarExpressionAst, sign: "+" | "-"): Term | null => {
  const root = unwrap(ast);
  // Preserve the scalar spelling (including parser-owned literal annotations)
  // while canonicalizing only the unary sign introduced by the rewrite.
  const identities = termIdentities(call, key, ast.span);
  if (!identities) return null;
  if (root.kind === "unary" && root.operator === "-") {
    return { sign: sign === "+" ? "-" : "+", text: call.logical.slice(root.operand.span.start, root.operand.span.end),
      wrapped: root.operand.kind === "group", syntax: unwrap(root.operand), identities };
  }
  return { sign, text: call.logical.slice(ast.span.start, ast.span.end), wrapped: ast.kind === "group", syntax: root, identities };
};
const zero: Term = { sign: "+", text: "0", wrapped: false, syntax: null, identities: [] };

const axisOfCoordinate = (call: PointCall, key: Axis) => {
  const parsed = expression(call, key);
  if (!parsed) return null;
  const ast = unwrap(parsed);
  const hasDelta = ast.kind === "binary" && (ast.operator === "+" || ast.operator === "-");
  const base = pointBaseOfAxis(call, key, hasDelta ? unwrap(ast.left) : ast);
  const term = hasDelta ? termFor(call, key, ast.right, ast.operator as "+" | "-") : zero;
  return base && term ? { base, term } : null;
};

const offsetInputs = (call: PointCall) => {
  const site = call.geometry.filter(entry => entry.parameterKey === "fromPoint" && !entry.runtimeOnly);
  const ref = site[0]?.reference;
  const arg = call.args.get("from");
  if (site.length !== 1 || !ref?.target || !arg || !["resolved", "deferred"].includes(ref.resolution)) return null;
  const part = geometryKey(ref.target);
  const spelling = call.logical.slice(arg.value.start, arg.value.end);
  if (!part || parseDslSourceReference(spelling).kind !== "valid") return null;
  const pointKey = "pointKey" in ref.target ? ref.target.pointKey : undefined;
  const axisSpelling = pointKey && ["start", "end", "center"].includes(pointKey) && spelling.endsWith("." + pointKey)
    ? spelling + "Point" : pointKey ? null : spelling;
  const dx = expression(call, "dx");
  const dy = expression(call, "dy");
  const x = dx ? termFor(call, "dx", dx, "+") : call.args.has("dx") ? null : zero;
  const y = dy ? termFor(call, "dy", dy, "+") : call.args.has("dy") ? null : zero;
  return axisSpelling && x && y ? { base: { ...part, spelling }, axisSpelling, x, y } : null;
};

const sameTerm = (a: Term, b: Term): boolean => {
  const key = (term: Term) => term.syntax === null ||
    (term.syntax.kind === "numberLiteral" && Object.is(term.syntax.value, 0) && term.sign === "+" && !term.identities.length)
    ? null : [term.sign, comparable(term.syntax), term.identities];
  return comparable(key(a)) === comparable(key(b));
};

const needsGroup = (term: Term, operator: "negate" | "axis") => {
  if (term.wrapped || !term.syntax) return false;
  const node = term.syntax;
  if (node.kind === "valueIf" || node.kind === "valueMatch") return true;
  if (node.kind !== "binary") return operator === "negate" && node.kind === "unary";
  return operator === "negate" || !["*", "/", "%", "^"].includes(node.operator);
};
const formattedTerm = (term: Term, operator: "negate" | "axis") =>
  needsGroup(term, operator) ? "(" + term.text + ")" : term.text;
const signed = (term: Term) => term.sign === "+" ? term.text : "-" + formattedTerm(term, "negate");
const withAxis = (base: string, axis: Axis, term: Term): string => term.syntax === null
  ? base + "." + axis
  : base + "." + axis + (term.sign === "+" ? " + " : " - ") + formattedTerm(term, "axis");

const editsFor = (
  source: SourceSnapshot, compiled: LastGoodDslDocument, call: PointCall,
  relative: { base: PointBase; x: Term; y: Term }, axisSpelling?: string
): CoordinateOffsetEdit[] | null => {
  const text = source.normalizedSource;
  const edits: CoordinateOffsetEdit[] = [];
  const add = (span: DslSpan, newText: string | ((from: number) => string)): boolean => {
    const physical = exactPhysicalSpan(compiled.spans, call.statement, span);
    const piece = physical?.segments.length === 1 && physical.sourceRevision === source.sourceRevision
      ? physical.segments[0] : null;
    const expectedText = call.logical.slice(span.start, span.end);
    if (!piece || text.slice(piece.from, piece.to) !== expectedText || !expectedText) return false;
    edits.push({ from: piece.from, to: piece.to, expectedText,
      newText: typeof newText === "string" ? newText : newText(piece.from) });
    return true;
  };
  const coordinate = call.construction === "coordinate";
  if (!add(call.nameSpan, coordinate ? "offset" : "coordinate")) return null;
  if (coordinate) {
    const x = call.args.get("x"), y = call.args.get("y");
    if (!x || !y) return null;
    const firstAxis = x.key.start < y.key.start ? "x" : "y";
    for (const [axis, arg] of [["x", x], ["y", y]] as const) {
      if (!add(arg.key, from => {
        if (axis !== firstAxis) return "d" + axis;
        const prefix = text.slice(text.lastIndexOf("\n", from - 1) + 1, from);
        const separator = /^[ \t]+$/.test(prefix) ? "\n" + prefix : " ";
        return "from: " + relative.base.spelling + "," + separator + "d" + axis;
      }) || !add(arg.value, signed(relative[axis]))) return null;
    }
  } else {
    const from = call.args.get("from");
    if (!from || !axisSpelling) return null;
    const missing: string[] = [];
    for (const axis of ["x", "y"] as const) {
      const arg = call.args.get("d" + axis);
      const value = withAxis(axisSpelling, axis, relative[axis]);
      if (!arg) missing.push(axis + ": " + value);
      else if (!add(arg.key, axis) || !add(arg.value, value)) return null;
    }
    const full = { start: from.key.start, end: from.value.end };
    if (missing.length) {
      if (!add(full, missing.join(", "))) return null;
    } else {
      const following = call.logical.slice(full.end).match(/^\s*,/);
      const before = call.logical.slice(0, full.start).match(/,\s*$/);
      const separator = following
        ? full.end + following[0].length - 1 : before ? before.index : undefined;
      // Remove only the authoritatively adjacent comma. Whitespace and comments
      // outside the removed slot are not reformatted.
      if (separator === undefined || !add(full, "") ||
          !add({ start: separator, end: separator + 1 }, "")) return null;
    }
  }
  edits.sort((a, b) => a.from - b.from);
  return edits.every((edit, index) => index === 0 || edits[index - 1]!.to <= edit.from) ? edits : null;
};

const rewrite = (text: string, edits: readonly CoordinateOffsetEdit[]) =>
  edits.reduceRight((source, edit) => source.slice(0, edit.from) + edit.newText + source.slice(edit.to), text);

const projectRange = (from: number, to: number, edits: readonly CoordinateOffsetEdit[]) => {
  let delta = 0;
  for (const edit of edits) {
    if (edit.from >= to) break;
    if (edit.to > from) return null;
    delta += edit.newText.length - edit.expectedText.length;
  }
  return { from: from + delta, to: to + delta };
};

const isLastGood = (compiled: CompiledDslDocument | null): compiled is LastGoodDslDocument =>
  !!compiled?.document && !!compiled.statementMap?.statementIdByStatementIndex && compiled.majorVersion === 1;

const graphShape = (compiled: LastGoodDslDocument, owner: number, counterpart: number, coordinate: boolean) => {
  const graph = compiled.typedDependencyGraph;
  if (!graph || graph.cycles.length) return null;
  const removed: TypedDependencyEdge[] = [];
  const kept: string[] = [];
  for (const edge of graph.edges) {
    if (edge.from.kind === "element" && edge.from.statementIndex === owner &&
        edge.to.kind === "geometry-stage" && edge.to.statementIndex === counterpart &&
        edge.to.stagePath.join(".") === "final" &&
        (edge.kind === "geometry-property" || (!coordinate && edge.kind === "geometry")) &&
        !edge.reason && (edge.requiredness ?? "required") === "required" && !edge.activation) {
      removed.push(edge);
    } else {
      kept.push(comparable({ kind: edge.kind, from: edge.from, to: edge.to, reason: edge.reason,
        requiredness: edge.requiredness ?? "required", activation: edge.activation }));
    }
  }
  // Scalar property reads of the two axes can canonicalize to one identical
  // geometry-stage edge. The source semantic proof still requires both axes.
  // A retained delta can itself read this base. Its independently checked
  // scalar AST and resolved references prove that exact role even if the
  // graph deduplicates it with an axis property edge.
  return removed.some(edge => edge.kind === (coordinate ? "geometry-property" : "geometry"))
    ? { kept: kept.sort(), removed: [...new Set(removed.map(edge => comparable([edge.from, edge.to])))] } : null;
};

const affectedClosure = (document: LastGoodDslDocument, target: number) => {
  const affected = new Set([target]);
  const edges = document.typedDependencyGraph?.edges ?? [];
  for (;;) {
    const count = affected.size;
    for (const edge of edges) if (affected.has(edge.to.statementIndex)) affected.add(edge.from.statementIndex);
    if (affected.size === count) return affected;
  }
};

const diagnosticKeys = (document: LastGoodDslDocument, affected: ReadonlySet<number>, edits: readonly CoordinateOffsetEdit[]) => {
  const keys: string[] = [];
  for (const item of [...document.diagnostics, ...document.bindingIssueDiagnostics ?? []]) {
    if (!item.physicalSpan?.segments.length) return null;
    const segments = item.physicalSpan.segments;
    const owners = document.statements.flatMap((statement, index) =>
      segments.every(seg => statement.physicalSpan.segments.some(site => site.from <= seg.from && site.to >= seg.to)) ? [index] : []);
    if (owners.length !== 1 || affected.has(owners[0]!)) return null;
    const ranges = segments.map(seg => projectRange(seg.from, seg.to, edits));
    if (ranges.some(range => range === null)) return null;
    keys.push(comparable([owners[0], ranges, item.code, item.severity, item.message, item.presentation, item.bindingId, item.elementId]));
  }
  return keys.sort();
};

const outputKeys = (document: LastGoodDslDocument, edits: readonly CoordinateOffsetEdit[]) => {
  const project = <T extends { layers: { sourceSpan?: { start: number; end: number } }[] }>(rows: readonly T[]) => rows.map(row => ({
    ...row, layers: row.layers.map(layer => {
      if (!layer.sourceSpan) return layer;
      const range = projectRange(layer.sourceSpan.start, layer.sourceSpan.end, edits);
      return { ...layer, sourceSpan: range && { start: range.from, end: range.to } };
    })
  }));
  return JSON.stringify([document.document.layouts, project(document.document.printOutputs), project(document.document.svgOutputs),
    [...document.layoutIdsByStatementIndex ?? []], [...document.outputIdsByStatementIndex ?? []]]);
};

const usesRetiredInputs = (document: LastGoodDslDocument, call: PointCall) => {
  const names = call.construction === "coordinate" ? ["x", "y"] : ["dx", "dy", "from"];
  const intervals = names.flatMap(key => {
    const arg = call.args.get(key);
    return arg ? exactPhysicalSpan(document.spans, call.statement, arg.key)?.segments ?? [] : [];
  });
  return [...document.numericConstructionInputReferences?.values() ?? []].some(ref => intervals.some(range =>
    range.from === ref.declarationRange.from && range.to === ref.declarationRange.to));
};

const matchingPoint = (call: PointCall) => {
  if (call.construction === "offset") return offsetInputs(call);
  const x = axisOfCoordinate(call, "x"), y = axisOfCoordinate(call, "y");
  return x && y && x.base.key === y.base.key ? { base: x.base, x: x.term, y: y.term } : null;
};

export const planCoordinateOffsetConversion = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number, anchor: number, direction: CoordinateOffsetDirection
): CoordinateOffsetProposal => {
  if (!isLastGood(compiled) || compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision || !Number.isSafeInteger(source.sourceRevision + 1)) return reject("stale");
  const ownerAt = (at: number) => queryDslAuthoredStatementAtCaret(source, compiled, at, statement =>
    statement.kind === "element" && statement.category === "point" && !!statement.name);
  const index = ownerAt(caret);
  if (index === null || ownerAt(anchor) !== index) return reject("unsupported");
  const call = functionCall(compiled, index);
  if (!call || call.construction !== (direction === "to-offset" ? "coordinate" : "offset")) return reject("unsupported");
  const match = matchingPoint(call);
  if (!match) {
    if (direction === "to-offset" && ["x", "y"].every(key => {
      const ast = expression(call, key);
      if (!ast) return false;
      // Only this dependency-free classification delegates to the existing
      // absolute-constant transformation; its canonical evaluator remains
      // the final admission authority for that separate operation.
      const constant = (node: ScalarExpressionAst): boolean => {
        const value = unwrap(node);
        switch (value.kind) {
          case "numberLiteral": return true;
          case "unary": return constant(value.operand);
          case "binary": return constant(value.left) && constant(value.right);
          case "call": return value.args.every(arg => constant(arg.expression));
          default: return false;
        }
      };
      return constant(ast);
    })) return { status: "not-relative-coordinate" };
    return reject("proof");
  }
  if (match.base.index === index || usesRetiredInputs(compiled, call)) return reject("proof");
  const edits = editsFor(source, compiled, call, match, "axisSpelling" in match ? match.axisSpelling : undefined);
  if (!edits) return reject("proof");
  const nextSource = rewrite(source.normalizedSource, edits);
  const ids = compiled.statementMap.statementIdByStatementIndex;
  const next = compiled.moduleRuntimeContext ? compileSourceSemanticRenameCandidate(nextSource, compiled) :
    compileDslDocument(nextSource, { sourceRevision: source.sourceRevision + 1, assignedStatementIds: ids });
  if (!isLastGood(next) || next.statements.length !== compiled.statements.length || !ids ||
      [...ids].some(([i, id]) => next.statementMap.statementIdByStatementIndex?.get(i) !== id)) return reject("proof");
  const otherCall = functionCall(next, index);
  const other = otherCall && matchingPoint(otherCall);
  if (!otherCall || otherCall.construction === call.construction || !other || match.base.key !== other.base.key ||
      !sameTerm(match.x, other.x) || !sameTerm(match.y, other.y)) return reject("proof");
  if (match.base.index === null) return reject("proof");
  const oldGraph = graphShape(compiled, index, match.base.index, call.construction === "coordinate");
  const newGraph = graphShape(next, index, match.base.index, otherCall.construction === "coordinate");
  if (!oldGraph || !newGraph || comparable(oldGraph) !== comparable(newGraph)) return reject("proof");
  const affected = affectedClosure(compiled, index);
  const oldDiagnostics = diagnosticKeys(compiled, affected, edits), newDiagnostics = diagnosticKeys(next, affected, []);
  if (!oldDiagnostics || !newDiagnostics || comparable(oldDiagnostics) !== comparable(newDiagnostics) ||
      outputKeys(compiled, edits) !== outputKeys(next, [])) return reject("proof");
  return { status: "planned", plan: { before: compiled, candidate: next, statementIndex: index,
    statementId: call.id, edits, affectedStatementIndices: affected } };
};
