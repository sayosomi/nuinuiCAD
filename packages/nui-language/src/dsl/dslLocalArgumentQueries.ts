import { geometryLocalArgumentParameters, parseCallLocalArgumentExpression } from "../scalars/callLocalArgumentReferences";
import { collectScalarExpressionReferences } from "../scalars/expressionReferenceCollector";
import { selectDslCaretTarget } from "./dslCaretTarget";
import { scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { bezierKnotScalarArguments, parseBezierKnots } from "./dslBezierKnots";
import { constructionFor, constructionSpecsFor } from "./dslConstructions";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfConstruction } from "./moduleGeometryInterfaces";
import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import {
  logicalOffsetForPhysicalPosition,
  logicalTextForProjection,
  physicalSpanForStatementRange,
  singlePhysicalSegment,
  statementProjectionAt
} from "./dslStatementProjection";
import type { DslSpan } from "./dslTypes";
import { dslRequiredValueTypeOf } from "./dslValueTypes";

const dotBeforeToken = (text: string, position: number) => {
  if (!Number.isInteger(position) || position < 1 || position > text.length) return -1;
  let start = position;
  while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1]!)) start -= 1;
  return text[start - 1] === "." && !/^[0-9]$/.test(text[start] ?? "") ? start - 1 : -1;
};

/** Cheap lexical gate for hosts before acquiring graph-backed semantics. */
export const mayHaveDslLocalArgumentAt = (text: string, position: number) => {
  const dot = dotBeforeToken(text, position);
  if (dot < 0) return false;
  if (!/^[A-Za-z_]/.test(text[dot + 1] ?? "")) return false;
  // A member suffix is not a local-reference primary.
  let before = dot - 1;
  while (before >= 0 && /\s/.test(text[before]!)) before--;
  return before < 0 || !/[A-Za-z0-9_?.\])]/.test(text[before]!);
};

const localReferences = (source: string, span: DslSpan) => {
  const { ast } = parseCallLocalArgumentExpression(source, span);
  return ast ? collectScalarExpressionReferences(ast, { includeCallLocalArguments: true })
    .filter(reference => reference.callLocalArgument && !reference.nestedCallLocalArgument) : [];
};

const enclosingGeometryArgument = (source: SourceSnapshot, position: number) => {
  if (source.normalizedSource.includes("\r") || position < 0 || position > source.normalizedSource.length) return null;
  const projected = statementProjectionAt(source, position);
  if (!projected.ok || !projected.value) return null;
  const projection = projected.value;
  const { statement } = projection;
  const text = logicalTextForProjection(projection);
  const caret = logicalOffsetForPhysicalPosition(projection, position);
  if (text === null || caret === null) return null;
  const drawable = statement.kind === "element" ? constructionFor(statement.category, statement.construction) : null;
  const declaredType = statement.kind === "typedDeclaration" && statement.valueType
    ? dslRequiredValueTypeOf(statement.valueType)?.kind : undefined;
  const pureType = declaredType === "point" || declaredType === "line" || declaredType === "path"
    ? declaredType : undefined;
  const initializer = pureType ? statement.payloadSpans.initializer : undefined;
  if (!drawable && (!initializer || caret < initializer.start || caret > initializer.end)) return null;

  const nest = scanDslNesting(text);
  const calls = [
    ...nest.matchedDelimiters.map(({ open, close }) => ({ open, end: close.index })),
    ...nest.unmatchedOpeners.map(open => ({ open, end: text.length }))
  ].filter(({ open, end }) => open.delimiter === "(" && open.index < caret && caret <= end)
    .sort((left, right) => left.open.index - right.open.index)
    .flatMap(({ open, end }) => {
      const name = /([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)\s*$/.exec(text.slice(0, open.index));
      if (!name || name[1] === "then" || name[1] === "else") return [];
      return [{ callee: name[1], start: name.index, span: { start: open.index + 1, end } }];
    });
  const call = calls[0];
  if (!call || (initializer && call.start < initializer.start)) return null;
  const spec = drawable?.construction === call.callee ? drawable : pureType
    ? constructionSpecsFor(call.callee).find(candidate => candidate.pureValueInterface &&
        isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfConstruction(candidate.category, candidate), pureType))
    : null;
  if (!spec) return null;

  let args = scanCallArgs(text, call.span).args;
  let slotNames: ReadonlySet<string> = new Set(geometryLocalArgumentParameters(spec).keys());
  if (calls.length !== 1) {
    const inner = calls[1];
    const list = args.find(arg => arg.key === "intermediates");
    if (calls.length !== 2 || spec.elementType !== "bezierCurve" || inner?.callee !== "knot" || !list) return null;
    const knot = parseBezierKnots(text, list.valueSpan).knots.find(entry =>
      entry.span.start === inner.start && entry.span.end === inner.span.end + 1);
    if (!knot) return null;
    args = [...knot.args];
    slotNames = new Set(bezierKnotScalarArguments(args).map(arg => arg.key));
  }
  const active = args.find(arg => arg.valueSpan.start <= caret && caret <= arg.valueSpan.end);
  if (!active?.key || !slotNames.has(active.key)) return null;
  const keys = args.flatMap(arg => arg.key ? [arg.key] : []);
  const prior = args.slice(0, args.indexOf(active)).filter(arg =>
    arg.key && arg.key !== active.key && arg.keySpan && slotNames.has(arg.key) &&
      (calls.length !== 1 || !spec.exclusiveGroups?.some(group => group.includes(active.key!) && group.includes(arg.key!))) &&
      arg.value.length > 0 && keys.indexOf(arg.key) === keys.lastIndexOf(arg.key));
  if (keys.indexOf(active.key) !== keys.lastIndexOf(active.key)) return null;
  const physical = (span: DslSpan) => {
    const result = singlePhysicalSegment(source, physicalSpanForStatementRange(projection, span));
    return result.ok ? result.value : null;
  };
  return { text, caret, active, prior, physical, call };
};

/** Incomplete prefixes are parsed only in a disposable in-memory operand slot. */
export const queryDslLocalArgumentCompletion = (source: SourceSnapshot, position: number) => {
  if (dotBeforeToken(source.normalizedSource, position) < 0) return null;
  const context = enclosingGeometryArgument(source, position);
  if (!context) return null;
  const { text, active, caret, prior, physical } = context;
  const prefix = /\.([A-Za-z_][A-Za-z0-9_]*|)$/.exec(text.slice(active.valueSpan.start, caret));
  if (!prefix) return null;
  const start = active.valueSpan.start + prefix.index;
  const suffix = /^[A-Za-z0-9_]*/.exec(text.slice(caret, active.valueSpan.end))![0];
  const end = caret + suffix.length;
  const placeholder = ".localArgumentCompletionHole";
  const replaced = text.slice(0, start) + placeholder + text.slice(end);
  const refs = localReferences(replaced, { start: active.valueSpan.start, end: active.valueSpan.end + placeholder.length - (end - start) });
  if (!refs.some(ref => ref.span.start === start && ref.span.end === start + placeholder.length)) return null;
  const range = physical({ start, end });
  if (!range) return null;
  return {
    range: { from: range.from + 1, to: range.to },
    names: prior.flatMap(arg => arg.key?.startsWith(prefix[1]!) ? [arg.key] : [])
  };
};

/** Fixed argument labels have navigation, not lexical symbol or rename identity. */
export const queryDslLocalArgumentUse = (source: SourceSnapshot, position: number, compiled: CompiledDslDocument) => {
  const map = compiled.spans.sourceMap;
  if (map.sourceRevision !== source.sourceRevision || map.source !== source.normalizedSource) return null;
  if (!mayHaveDslLocalArgumentAt(source.normalizedSource, position)) return null;
  const context = enclosingGeometryArgument(source, position);
  if (!context) return null;
  const { text, active, prior, physical, call } = context;
  // The label text (not its leading dot) owns the target. Project all proven
  // candidates before applying the shared inside/terminal/tie relation.
  const candidates = localReferences(text, active.valueSpan).flatMap(ref => {
    const keySpan = prior.find(arg => arg.key === ref.name)?.keySpan;
    const span = physical({ start: ref.span.start + 1, end: ref.span.end });
    const declarationRange = keySpan && physical(keySpan);
    return span && declarationRange ? [{ name: ref.name, span, declarationRange }] : [];
  });
  const target = selectDslCaretTarget(candidates, position, source.normalizedSource.length);
  if (!target) return null;
  const callStart = physical({ start: call.span.start - 1, end: call.span.start });
  const callEnd = physical({ start: call.span.end, end: call.span.end + 1 });
  if (!callStart || !callEnd || compiled.diagnostics.some(diagnostic =>
    diagnostic.severity === "error" && diagnostic.physicalSpan?.segments.some(segment =>
      segment.from < callEnd.to && segment.to > callStart.from
    )
  )) return null;
  return { name: target.name, referenceRange: target.span, declarationRange: target.declarationRange };
};
