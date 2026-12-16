import { bezierPriorParentSlots, geometryLocalArgumentParameters, parseCallLocalArgumentExpression } from "../scalars/callLocalArgumentReferences";
import { collectScalarExpressionReferences } from "../scalars/expressionReferenceCollector";
import { getBuiltinFunctionDefinition } from "../scalars/builtinFunctions";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { createGraphExternalNamespaceResolver } from "../document/multiDocumentImportGraph";
import type { MultiDocumentPublicApiEntry } from "../document/multiDocumentPublicApi";
import { documentRecordTypeIdentity } from "./recordSemanticAnalysis";
import { parseDslReferenceToken } from "./dslReferenceTokens";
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
  statementProjectionAt,
  type StatementProjectionAt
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

const localReferences = (source: string, span: DslSpan, rolePostfix?: true) => {
  const { ast } = parseCallLocalArgumentExpression(source, span, rolePostfix);
  return ast ? collectScalarExpressionReferences(ast, { includeCallLocalArguments: true })
    .filter(reference => reference.callLocalArgument && !reference.nestedCallLocalArgument) : [];
};

const enclosingArgument = (
  source: SourceSnapshot, position: number, compiled?: CompiledDslDocument, preparedProjectionAt?: StatementProjectionAt
) => {
  if (source.normalizedSource.includes("\r") || position < 0 || position > source.normalizedSource.length) return null;
  const projected = preparedProjectionAt ? preparedProjectionAt(position) : statementProjectionAt(source, position);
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

  const nest = scanDslNesting(text);
  const calls = [
    ...nest.matchedDelimiters.map(({ open, close }) => ({ open, end: close.index })),
    ...nest.unmatchedOpeners.map(open => ({ open, end: text.length }))
  ].filter(({ open, end }) => open.delimiter === "(" && open.index < caret && caret <= end)
    .sort((left, right) => left.open.index - right.open.index)
    .flatMap(({ open, end }) => {
      const name = /((?:::)?[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)\s*$/.exec(text.slice(0, open.index));
      if (!name || name[1] === "if" || name[1] === "then" || name[1] === "else") return [];
      return [{ callee: name[1], start: name.index, span: { start: open.index + 1, end } }];
    });
  const physical = (span: DslSpan) => {
    const result = singlePhysicalSegment(source, physicalSpanForStatementRange(projection, span));
    return result.ok ? result.value : null;
  };
  const inner = calls.at(-1);
  if (inner) {
    const namespace = compiled?.sourceLexicalNamespace;
    const statementIndex = projection.statementIndex ?? compiled?.statements.findIndex(candidate =>
      candidate.documentRange.from === statement.documentRange.from && candidate.documentRange.to === statement.documentRange.to
    ) ?? -1;
    const path = parseDslReferenceToken(inner.callee);
    const runtime = compiled?.moduleRuntimeContext;
    const externalNamespaceResolver = runtime?.valid
      ? createGraphExternalNamespaceResolver(runtime.graph, runtime.rootDocumentId)
      : undefined;
    const resolved = statementIndex >= 0 && namespace
      ? resolveSourceLexicalPath(namespace, statementIndex, path, { externalNamespaceResolver }) : null;
    const external = resolved?.kind === "external" ? resolved.member.value as MultiDocumentPublicApiEntry : null;
    const definitionRecord = resolved?.kind === "resolved" && resolved.declaration.kind === "recordDefinition"
      ? namespace?.recordSemanticAnalysis?.definitionsByStatementId.get(resolved.declaration.statementId)
      : external?.family === "record"
        ? runtime?.graph.nodes.get(external.identity.documentId)?.artifact.sourceLexicalNamespace.recordSemanticAnalysis
          ?.definitionsByStatementId.get(documentRecordTypeIdentity(external.identity.documentId, external.identity.localIdentity))
        : undefined;
    const moduleTop = statement.kind === "moduleInstance" && inner === calls[0] && inner.callee === statement.moduleName;
    const moduleAnalysis = (runtime?.valid ? runtime.analysisFor(runtime.rootDocumentId) : undefined)
      ?? compiled?.moduleSemanticAnalysis ?? compiled?.sourceSemanticAnalysis;
    const moduleInstance = moduleTop ? moduleAnalysis?.instances.find(candidate =>
      candidate.statementIndex === statementIndex && candidate.calleeResolution === "resolved") : undefined;
    const moduleDefinition = resolved?.kind === "resolved" && resolved.declaration.kind === "moduleDefinition"
      ? compiled?.statements[resolved.declaration.statementIndex] : undefined;
    const builtin = getBuiltinFunctionDefinition(inner.callee);
    const builtinSignature = !moduleTop && !definitionRecord && builtin?.signatures.every(signature => signature.callingStyle === "named")
      ? builtin.signatures.find(signature => signature.callingStyle === "named") : undefined;
    const parameters = moduleTop && moduleInstance
      ? moduleInstance.parameterBindings.map(binding => ({ name: binding.parameterName, type: binding.parameterValueType }))
      : moduleTop && moduleDefinition?.kind === "moduleDefinition"
        ? moduleDefinition.parameters.map(parameter => ({ name: parameter.name, type: parameter.valueType }))
        : moduleTop && external?.family === "module"
          ? runtime?.definitionFor(external.identity)?.parameters.map(parameter => ({ name: parameter.name, type: parameter.valueType }))
        : definitionRecord ? definitionRecord.fields
        : builtinSignature?.parameters;
    if (parameters) {
      const names = new Set(parameters.map(parameter => parameter.name));
      const numeric = new Set(parameters.filter(parameter =>
        typeof parameter.type === "object" && parameter.type?.kind === "number").map(parameter => parameter.name));
      const args = scanCallArgs(text, inner.span).args;
      const active = args.find(arg => arg.valueSpan.start <= caret && caret <= arg.valueSpan.end);
      if (!active?.key || !names.has(active.key) || args.filter(arg => arg.key === active.key).length !== 1) return null;
      const prior = args.slice(0, args.indexOf(active)).filter(arg =>
        arg.key && numeric.has(arg.key) && arg.keySpan && arg.value.length > 0 &&
        args.filter(other => other.key === arg.key).length === 1);
      return { text, caret, active, prior, physical, call: inner };
    }
  }

  if (!drawable && (!initializer || caret < initializer.start || caret > initializer.end)) return null;
  const call = calls[0];
  if (!call || (initializer && call.start < initializer.start)) return null;
  const spec = drawable?.construction === call.callee ? drawable : pureType
    ? constructionSpecsFor(call.callee).find(candidate => candidate.pureValueInterface &&
        isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfConstruction(candidate.category, candidate), pureType))
    : null;
  if (!spec) return null;

  let args = scanCallArgs(text, call.span).args;
  let priorParent: typeof args = [];
  let slotNames: ReadonlySet<string> = new Set(geometryLocalArgumentParameters(spec).keys());
  if (calls.length !== 1) {
    const inner = calls[1];
    const list = args.find(arg => arg.key === "intermediates");
    if (calls.length !== 2 || spec.elementType !== "bezierCurve" || inner?.callee !== "knot" || !list) return null;
    const knot = parseBezierKnots(text, list.valueSpan).knots.find(entry =>
      entry.span.start === inner.start && entry.span.end === inner.span.end + 1);
    if (!knot || args.filter(arg => arg.key === "intermediates").length !== 1) return null;
    priorParent = bezierPriorParentSlots(args, list.valueSpan.start, arg => arg.valueSpan.start)
      .filter(arg => arg.keySpan && arg.value.length > 0);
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
  return { text, caret, active, prior: [...priorParent, ...prior], physical, call };
};

/** Incomplete prefixes are parsed only in a disposable in-memory operand slot. */
export const queryDslLocalArgumentCompletion = (
  source: SourceSnapshot, position: number, compiled?: CompiledDslDocument, rolePostfix?: true
) => {
  if (dotBeforeToken(source.normalizedSource, position) < 0) return null;
  const context = enclosingArgument(source, position, compiled);
  if (!context) return null;
  const { text, active, caret, prior, physical } = context;
  const prefix = /\.([A-Za-z_][A-Za-z0-9_]*|)$/.exec(text.slice(active.valueSpan.start, caret));
  if (!prefix) return null;
  const start = active.valueSpan.start + prefix.index;
  const suffix = /^[A-Za-z0-9_]*/.exec(text.slice(caret, active.valueSpan.end))![0];
  const end = caret + suffix.length;
  const placeholder = ".localArgumentCompletionHole";
  const replaced = text.slice(0, start) + placeholder + text.slice(end);
  const refs = localReferences(replaced, { start: active.valueSpan.start, end: active.valueSpan.end + placeholder.length - (end - start) }, rolePostfix);
  if (!refs.some(ref => ref.span.start === start && ref.span.end === start + placeholder.length)) return null;
  const range = physical({ start, end });
  if (!range) return null;
  return {
    range: { from: range.from + 1, to: range.to },
    names: prior.flatMap(arg => arg.key?.startsWith(prefix[1]!) ? [arg.key] : [])
  };
};

/** Fixed argument labels have navigation, not lexical symbol or rename identity. */
export const queryDslLocalArgumentUse = (
  source: SourceSnapshot, position: number, compiled: CompiledDslDocument, preparedProjectionAt?: StatementProjectionAt
) => {
  const map = compiled.spans.sourceMap;
  if (map.sourceRevision !== source.sourceRevision || map.source !== source.normalizedSource) return null;
  if (!mayHaveDslLocalArgumentAt(source.normalizedSource, position)) return null;
  const context = enclosingArgument(source, position, compiled, preparedProjectionAt);
  if (!context) return null;
  const { text, active, prior, physical, call } = context;
  // The label text (not its leading dot) owns the target. Project all proven
  // candidates before applying the shared inside/terminal/tie relation.
  const rolePostfix = compiled.stagedRootScalarReferenceRoles ??
    (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  const candidates = localReferences(text, active.valueSpan, rolePostfix).flatMap(ref => {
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
