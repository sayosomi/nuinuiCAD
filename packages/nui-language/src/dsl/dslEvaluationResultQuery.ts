import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import type { ScalarEvaluation, ScalarValue } from "../scalars/types";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslSpan } from "./dslTypes";
import { physicalSpanForLogicalRange, physicalToLogicalOffset } from "./logicalStatementSourceMap";

type Primitive = "number" | "boolean" | "string";
type EvaluationValue = Extract<ScalarValue, { kind: Primitive }>;
export type ScalarInspectionRole =
  | { role: "operand" | "left" | "right" | "expression" }
  | { role: "argument"; index: number };

type ScalarInspectionAddress = {
  bindingId: string;
  sourceOrder: number;
  rootSpan: DslSpan;
  targetPath: readonly ScalarInspectionRole[];
  targetSpan: DslSpan;
};

export type ScalarInspectionSelector = ScalarInspectionAddress & (
  | { mode: "ordinary" }
  | { mode: "ordered"; versionId: string; statementId: string }
);

export type ScalarInspectionNode = {
  path: readonly ScalarInspectionRole[];
  span: DslSpan;
  value: EvaluationValue;
};

export type ScalarInspectionResult =
  | { selector: ScalarInspectionSelector; status: "unavailable"; reason: "not-provable" }
  | { selector: ScalarInspectionSelector; status: "ok"; ownerRoot: EvaluationValue; nodes: readonly ScalarInspectionNode[] };

type BindingProof = {
  bindingId: string;
  statementId: string;
  versionId: string;
  type: Primitive;
};

export type DslEvaluationResultTarget = {
  owner: BindingProof;
  reference?: BindingProof;
  token: { from: number; to: number };
  expression: string;
  requiresExecutionOrdering: boolean;
};

const primitive = (kind: string | undefined): kind is Primitive =>
  kind === "number" || kind === "boolean" || kind === "string";

const lowerBound = (length: number, before: (position: number) => boolean): number => {
  let lo = 0;
  let hi = length;
  while (lo < hi) {
    const m = lo + Math.floor((hi - lo) / 2);
    if (before(m)) lo = m + 1;
    else hi = m;
  }
  return lo;
};

const sameSpan = (left: DslSpan, right: DslSpan): boolean =>
  left.start === right.start && left.end === right.end;

/** Reads only the selected parsed statement and its existing compiler identities. */
export const queryDslEvaluationResult = (
  compiled: CompiledDslDocument,
  caret: { line: number; character: number }
): DslEvaluationResultTarget | null => {
  const { statementMap, bindingAnalysis, bindingVersions, spans, statements } = compiled;
  if (!statementMap || !bindingAnalysis || !bindingVersions || compiled.moduleRuntimeContext ||
      !Number.isInteger(caret.line) || !Number.isInteger(caret.character) ||
      caret.line < 0 || caret.character < 0) return null;
  const map = spans.sourceMap;
  const line = caret.line + 1;
  const logical = map.statements[lowerBound(map.statements.length, (i) => map.statements[i]!.range.endLine < line)];
  if (!logical || line < logical.range.startLine) return null;

  let offset = logical.range.from;
  for (let row = logical.range.startLine; row < line; row++) {
    while (offset < logical.range.to && map.source[offset] !== "\n") offset++;
    if (offset >= logical.range.to) return null;
    offset++;
  }
  for (let col = 0; col < caret.character; col++, offset++) {
    if (offset >= logical.range.to || map.source[offset] === "\n") return null;
  }
  const local = physicalToLogicalOffset(map, logical, offset);
  if (local === null) return null;

  const startAt = (i: number) => statements[i]!.documentRange.from;
  const start = lowerBound(statements.length, (i) => startAt(i) < logical.range.from);
  const end = lowerBound(statements.length, (i) => startAt(i) <= logical.range.from);
  const { catalog } = bindingAnalysis;
  const plainDeclaration = (index: number) => {
    const statement = statements[index];
    const statementId = statementMap.statementIdByStatementIndex?.get(index);
    if (statement?.kind !== "typedDeclaration" || statement.bindingKind !== "const" ||
        !statementId || !statement.nameSpan || !statement.payloadSpans.initializer) return null;
    const type = statement.valueType?.kind;
    if (!primitive(type)) return null;
    const bindingId = bindingIdForStableStatementId(statementId);
    const binding = catalog.bindingsById.get(bindingId);
    if (!binding || binding.kind !== "typed" || binding.mutability !== "const" ||
        binding.declaredType?.kind !== type || binding.statementIndex !== index ||
        binding.name !== statement.name || !binding.nameSpan || !sameSpan(binding.nameSpan, statement.nameSpan)) return null;
    for (let scopeId: string | null = binding.effectiveScopeId; scopeId !== null;) {
      const scope = catalog.scopeIndex.scopes.get(scopeId);
      if (!scope || (scope.kind !== "group" && scope.kind !== "root")) return null;
      scopeId = scope.parentId;
    }
    const ids = bindingVersions.versionIdsByBindingId.get(bindingId);
    const version = ids?.length === 1 ? bindingVersions.versionsById.get(ids[0]!) : undefined;
    if (!version || version.kind !== "declare" || version.id !== statementId ||
        version.bindingId !== bindingId || version.declaredType.kind !== type ||
        version.control.kind !== "linear" || version.control.ownerChain.length !== 0 ||
        version.initialState.kind === "poisoned" || !version.initializer) return null;
    const proof = { bindingId, statementId, versionId: version.id, type };
    return { statement, nameSpan: statement.nameSpan, proof, version };
  };

  let statementIndex: number | undefined;
  for (let i = start; i < end; i++) {
    if (statements[i]!.kind !== "typedDeclaration") continue;
    if (statementIndex !== undefined) return null;
    statementIndex = i;
  }
  if (statementIndex === undefined) return null;
  const owner = plainDeclaration(statementIndex);
  if (!owner || spans.logicalStatementByRangeFrom.get(owner.statement.documentRange.from) !== logical) return null;

  const inside = (span: DslSpan) => local >= span.start && local < span.end;
  let tokenSpan = owner.nameSpan;
  let reference: BindingProof | undefined;
  let expression = owner.statement.initializer;
  if (!inside(owner.nameSpan)) {
    const node = owner.version.initializer;
    if (node?.kind !== "reference" || !node.bindingId || node.optionalCollectionMatch ||
        node.type?.kind !== owner.proof.type) return null;
    const targetBinding = catalog.bindingsById.get(node.bindingId);
    const target = targetBinding ? plainDeclaration(targetBinding.statementIndex) : null;
    if (!target || target.proof.bindingId !== node.bindingId || target.proof.type !== owner.proof.type) return null;
    tokenSpan = { start: node.nameSpan.start, end: node.nameSpan.end };
    if (!inside(tokenSpan)) return null;
    reference = target.proof;
    expression = logical.logicalText.slice(tokenSpan.start, tokenSpan.end);
  }
  const physical = physicalSpanForLogicalRange(map, logical, tokenSpan);
  const token = physical?.segments.length === 1 ? physical.segments[0] : undefined;
  if (!token || offset < token.from || offset >= token.to) return null;
  return {
    owner: owner.proof, reference, token, expression,
    requiresExecutionOrdering: bindingVersions.requiresExecutionOrdering === true
  };
};

type RuntimeScalarResults = {
  computedScalarBindings?: ReadonlyMap<string, ScalarEvaluation>;
  computedScalarBindingVersions?: ReadonlyMap<string, {
    versionId: string; statementId: string; bindingId: string; status: string; evaluation?: ScalarEvaluation;
  }>;
};

const matchingValue = (evaluation: ScalarEvaluation | undefined, kind: Primitive): EvaluationValue | null =>
  evaluation?.status === "ok" && evaluation.type.kind === kind && evaluation.value.kind === kind &&
    (evaluation.value.kind !== "number" || Number.isFinite(evaluation.value.value))
    ? evaluation.value : null;

/** Consumes the canonical evaluation; never evaluates an expression in the UI. */
export const readDslEvaluationResult = (target: DslEvaluationResultTarget, result: RuntimeScalarResults): EvaluationValue | null => {
  const read = (binding: BindingProof) => {
    const current = matchingValue(result.computedScalarBindings?.get(binding.bindingId), binding.type);
    if (!current || !target.requiresExecutionOrdering) return current;
    const history = result.computedScalarBindingVersions?.get(binding.versionId);
    if (history?.status !== "executed" || history.versionId !== binding.versionId ||
        history.bindingId !== binding.bindingId || history.statementId !== binding.statementId) return null;
    const observed = matchingValue(history.evaluation, binding.type);
    return observed && Object.is(observed.value, current.value) ? current : null;
  };
  const owner = read(target.owner);
  if (!owner || !target.reference) return owner;
  const reference = read(target.reference);
  return reference && Object.is(owner.value, reference.value) ? reference : null;
};
