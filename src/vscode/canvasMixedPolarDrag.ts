import type { NumericBindingRuntimeEntry } from "../geometry/numericBindingRuntime";
import { atan2Degrees360, sourceOwnerForRuntimeElementId, staticSourceOwnerForStatement, resolveSourceLexicalPath, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { geometryDragSourceProofFor } from "@nuinuicad/nui-language/document";
import { polarPointGeometryKernel } from "../geometry/geometryValueKernels";
import { computedReferencePathValue } from "../geometry/numericExpressionsRuntime";
import type { MixedPolarDragConstraint } from "../model/mixedPolarDrag";
import type { CadElement, EvaluationResult } from "../types/geometry";

const bareName = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const finalStage = (stagePath: readonly string[] | undefined) =>
  stagePath?.length === 1 && stagePath[0] === "final";

export const mixedPolarDragConstraintFor = (
  compiled: CompiledDslDocument,
  evaluation: EvaluationResult,
  point: Extract<CadElement, { type: "polarOffsetPoint" }>,
  savedDependencyCount: number,
  graphBindings?: readonly NumericBindingRuntimeEntry[]
): MixedPolarDragConstraint | null => {
  const map = compiled.statementMap;
  if (!map || map.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
      savedDependencyCount > 1 || !point.name || point.fromPoint?.mode !== "reference" ||
      evaluation.errors.length || evaluation.geometryValueErrors?.length) return null;

  const ownerDocument = { ...compiled, statementMap: map };
  const sourceOf = (id: string) => {
    const owner = sourceOwnerForRuntimeElementId(ownerDocument, id);
    if (owner?.kind !== "ordinary" || owner.source?.kind === "dependency-saved") return null;
    const statement = compiled.statements[owner.sourceStatementIndex];
    return statement?.kind === "element" && !statement.extractPart &&
      statement.sourceRevision === map.sourceRevision &&
      map.elementIdByStatementIndex.get(owner.sourceStatementIndex) === id
      ? { statement, index: owner.sourceStatementIndex } : null;
  };
  const target = sourceOf(point.id);
  if (target?.statement.construction !== "polar") return null;
  const scope = target.statement.enclosing;
  const namespace = compiled.namespaceTransition ? compiled.sourceLexicalNamespace : undefined;
  const targetScope = namespace?.scopeIndex.scopeOfStatement.get(target.index);
  if (namespace) {
    // An ordinary root-owned Source declaration can live at any named lexical
    // depth. The shared static owner rejects dynamic/control/module scopes.
    if (!targetScope || staticSourceOwnerForStatement(namespace, target.index)?.boundary.kind !== "root") return null;
  } else if (scope) {
    const group = compiled.statements[scope.statementIndex];
    if (scope.branch !== "then" || group?.kind !== "group" || group.enclosing) return null;
  }
  const sameScope = (id: string) => {
    const source = sourceOf(id);
    if (!source) return null;
    if (namespace) return namespace.scopeIndex.scopeOfStatement.get(source.index) === targetScope ? source : null;
    return source.statement.enclosing?.statementIndex === scope?.statementIndex &&
      source.statement.enclosing?.branch === scope?.branch ? source : null;
  };
  const namedPoint = (id: string) => {
    const source = sameScope(id);
    const geometry = evaluation.computedGeometry.get(id);
    return source?.statement.category === "point" && geometry?.kind === "point" && geometry.name &&
      Number.isFinite(geometry.x) && Number.isFinite(geometry.y) ? geometry : null;
  };
  const attr = (name: string) => {
    const matches = target.statement.attrs.filter(attribute => attribute.key === name);
    const value = matches.length === 1 ? matches[0] : undefined;
    return value?.physicalSpan?.sourceRevision === map.sourceRevision &&
      value.physicalSpan.segments.length === 1 ? value.value : undefined;
  };

  const origin = namedPoint(point.fromPoint.pointId);
  const start = namedPoint(point.id);
  if (!origin || !start || !bareName.test(attr("from") ?? "") || attr("from") !== origin.name) return null;
  const fixed = typeof point.angleDeg === "number" ? "distance" : "angle";
  const freeKey = fixed === "angle" ? "distance" : "angleDeg";
  const fixedKey = fixed === "angle" ? "angleDeg" : "distance";
  const initialValue = point[freeKey];
  const fixedInput = point[fixedKey];
  const fixedText = attr(fixed);
  if (typeof initialValue !== "number" || !Number.isFinite(initialValue) || fixed === "angle" && initialValue <= 0 ||
      !attr(fixed === "angle" ? "distance" : "angle") ||
      !geometryDragSourceProofFor(compiled, "module")(point, [freeKey]) ||
      typeof fixedInput !== "object" || fixedInput.kind !== "expression" || !fixedText) return null;

  const graphEntries = graphBindings?.filter(entry => entry.elementId === point.id && entry.parameterKey === fixedKey);
  const binding = graphBindings
    ? graphEntries?.length === 1 ? graphEntries[0] : undefined
    : compiled.numericBindings?.get(`${target.index}:${fixedKey}`);
  const expression = binding?.typedExpression;
  if (binding?.expression !== fixedInput.expression || expression?.type?.kind !== "number") return null;
  let boundValue: number | undefined;
  if (expression.kind === "reference" && (namespace || !scope) && savedDependencyCount === 0 &&
      bareName.test(fixedText) && expression.name === fixedText && expression.bindingId) {
    const versions = compiled.bindingVersions;
    const versionIds = versions?.versionIdsByBindingId.get(expression.bindingId);
    const version = versionIds?.length === 1 ? versions?.versionsById.get(versionIds[0]!) : undefined;
    const declaration = version ? compiled.statements[version.sourceOrder] : undefined;
    const value = evaluation.computedScalarBindings?.get(expression.bindingId);
    const lexicallyIdentical = namespace
      ? (() => {
          const lookup=resolveSourceLexicalPath(namespace,target.index,{absolute:false,segments:[fixedText]});
          return !!version && lookup.kind==="resolved" && lookup.declaration.kind==="typedDeclaration" &&
            lookup.declaration.statementIndex===version?.sourceOrder && lookup.declaration.scopeId===version.scopeId &&
            lookup.declaration.statement===declaration &&
            staticSourceOwnerForStatement(namespace,lookup.declaration.statementIndex)?.boundary.kind==="root";
        })()
      : (() => {
          const matches=compiled.statements.filter(statement=>
            statement.kind==="typedDeclaration"&&!statement.enclosing&&statement.name===fixedText);
          return version?.scopeId==="root"&&matches.length===1&&matches[0]===declaration;
        })();
    if (version && version.sourceOrder < target.index && lexicallyIdentical &&
        declaration?.kind === "typedDeclaration" && declaration.valueType?.kind === "number" &&
        value?.status === "ok" && value.value.kind === "number") boundValue = value.value.value;
  } else if (fixed === "angle" && expression.kind === "call" && expression.target?.name === "angle" &&
      expression.args.length === 2) {
    const authored = /^angle\s*\(\s*([^,()]+)\s*,\s*([^,()]+)\s*\)$/u.exec(fixedText);
    const from = expression.args[0];
    const to = expression.args[1];
    const fromTarget = from?.kind === "geometryReference" ? from.target : undefined;
    const toTarget = to?.kind === "geometryReference" ? to.target : undefined;
    if (!fromTarget || !toTarget ||
        (fromTarget.kind && fromTarget.kind !== "drawable") || (toTarget.kind && toTarget.kind !== "drawable") ||
        fromTarget.pointKey || toTarget.pointKey || fromTarget.geometryType !== "point" || toTarget.geometryType !== "point" ||
        !finalStage(fromTarget.stagePath) || !finalStage(toTarget.stagePath) ||
        !authored || !bareName.test(authored[1]!.trim()) || !bareName.test(authored[2]!.trim()) ||
        origin.name !== authored[1]!.trim() || fromTarget.statementId !== origin.elementId) return null;
    const heading = namedPoint(toTarget.statementId);
    if (!heading || heading.name !== authored[2]!.trim()) return null;
    // Use the same scalar kernel as angle(point, point) in both evaluators.
    // Coincident points are defined as zero degrees, not an unknown heading.
    boundValue = atan2Degrees360(heading.y - origin.y, heading.x - origin.x);
  } else if (fixed === "distance" && expression.kind === "geometryProperty" &&
      expression.property === "length" && expression.elementId && finalStage(expression.stagePath) &&
      fixedText === `${expression.elementName}#length` && bareName.test(expression.elementName)) {
    const guide = evaluation.computedGeometry.get(expression.elementId);
    const guideSource = sameScope(expression.elementId);
    if (guideSource?.statement.name === expression.elementName && guide?.name === expression.elementName) {
      const length = computedReferencePathValue(guide, "length");
      if (typeof length === "number") boundValue = length;
    }
  }
  if (boundValue === undefined || !Number.isFinite(boundValue) ||
      (fixed === "distance" && boundValue <= 0)) return null;

  const distance = fixed === "distance" ? boundValue : initialValue;
  const angle = fixed === "angle" ? boundValue : initialValue;
  const expected = polarPointGeometryKernel(origin, angle, distance);
  if (!Number.isFinite(expected.x) || !Number.isFinite(expected.y) ||
      Math.hypot(expected.x - start.x, expected.y - start.y) > distance * 1e-10 ||
      (start.x === origin.x && start.y === origin.y)) return null;
  return fixed === "angle" ? { fixed, angleDeg: angle, origin, start, initialValue } :
    { fixed, distance, origin, start, initialValue };
};
