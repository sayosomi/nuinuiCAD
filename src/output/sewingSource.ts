import {
  bindingIdForStableStatementId,
  createNuiDiagnosticSourceProjection,
  geometryValueOccurrenceKey,
  parseDslAuthoredGeometryOperandReference,
  parseDslSourceReference,
  resolveSourceLexicalPath,
  resolveTransformationStageSelection,
  scanCallArgs,
  scanScalarSourceLiteral,
  type DslStatement
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { ComputedGeometryValue, EvaluationResult } from "../geometry/evaluationTypes";
import { runtimeDrawableAtStage } from "../geometry/runtimeDrawablePublication";

export type Source = Extract<DslStatement, { kind: "sewing" }>;
export type Assembly = NonNullable<LastGoodDslDocument["sewingAssemblies"]>[number];
export type Piece = Assembly["front"];
export type Member = Assembly["free"][number];
export const attr = (source: Source, key: string) => source.attrs.find((a) => a.key === key)?.value;
export function list(source: Source, key: string) {
  const raw = attr(source, key) ?? "[]";
  const scan = scanCallArgs(raw, { start: 1, end: raw.length - 1 });
  if (!raw.startsWith("[") || !raw.endsWith("]") || scan.errors.length || scan.args.some((arg) => arg.key))
    throw Error(source.name + " の " + key + " をリストで指定してください。");
  return scan.args.map((arg) => arg.value);
}

// Encode authored components before joining side selectors.
export function id(name: string): string {
  if (name.includes(".")) return name.split(".").map(id).join(".");
  if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) && !name.startsWith("_u_")) return name;
  return "_u_" + Array.from(name, (c) => c.codePointAt(0)!.toString(16)).join("_");
}
export const memberId = (m: Member) => id(m.name) + (m.side ? "." + m.side : "");

function validField(key: string, n: number) {
  if (!Number.isFinite(n)) return false;
  if (key === "pitchMm") return n >= 0.1 && n <= 100;
  if (key === "roughness") return n >= 0 && n <= 1;
  if (["bend", "toleranceMm", "insetMm"].includes(key)) return n >= 0;
  return ["weftDeg", "rootAngleDeg", "endAngleDeg"].includes(key) || n > 0;
}

export type Values = ReturnType<typeof sewingValues>;
export function sewingValues(doc: LastGoodDslDocument, result: EvaluationResult) {
  const projection = createNuiDiagnosticSourceProjection(doc.spans.sourceMap.source);
  function where(source: Source, key?: string) {
    const span = (key && source.payloadPhysicalSpans?.[key]) || source.namePhysicalSpan || source.physicalSpan;
    const start = doc.statements.includes(source)
      ? projection.fromOffsets(span.segments[0] ?? source.documentRange)?.start
      : undefined;
    return (start ? start.line + 1 : source.line) + " 行目 " + source.name;
  }
  function number(source: Source, value: string, key: string) {
    const negative = value.startsWith("-");
    const literal = scanScalarSourceLiteral(negative ? value.slice(1).trim() : value, true);
    if (literal?.kind === "number") return negative ? -literal.value : literal.value;
    const index = doc.statements.indexOf(source);
    const ref = parseDslSourceReference(value);
    if (
      index >= 0 &&
      doc.sourceLexicalNamespace &&
      ref.kind === "valid" &&
      !ref.reference.property &&
      !ref.reference.occurrenceRange &&
      !ref.reference.postfix?.length
    ) {
      const found = resolveSourceLexicalPath(doc.sourceLexicalNamespace, index, ref.reference.path);
      if (found.kind === "resolved" && found.declaration.statement.kind === "typedDeclaration") {
        const scalar = result.computedScalarBindings?.get(
          bindingIdForStableStatementId(found.declaration.statementId)
        );
        if (scalar?.status === "ok" && scalar.value.kind === "number") return scalar.value.value;
      }
    }
    throw new Error(where(source, key) + " の「" + value + "」には数値または数値の const を指定してください。");
  }
  function field(source: Source, key: string, fallback?: number) {
    const raw = attr(source, key);
    const n = raw === undefined ? fallback : number(source, raw, key);
    if (n === undefined || !validField(key, n)) throw Error(where(source, key) + " の " + key + " が範囲外です。");
    return n;
  }
  function choice(source: Source, key: string, values: string[], fallback?: string) {
    const raw = attr(source, key) ?? (fallback ? "@" + fallback : "");
    if (!raw.startsWith("@") || !values.includes(raw.slice(1)))
      throw Error(where(source, key) + " の " + key + " を確認してください。");
    return raw.slice(1);
  }
  function rgb(source: Source) {
    const raw = attr(source, "linearRGB") ?? "";
    const scan = scanCallArgs(raw, { start: 1, end: raw.length - 1 });
    if (
      raw.startsWith("(") &&
      raw.endsWith(")") &&
      !scan.errors.length &&
      scan.args.length === 3 &&
      scan.args.every((a) => !a.key)
    ) {
      const channels = scan.args.map((a) => number(source, a.value, "linearRGB"));
      if (channels.every((c) => c >= 0 && c <= 1)) return channels;
    }
    throw new Error(
      where(source, "linearRGB") + " の linearRGB は 0～1 の数値 3 個を (R, G, B) と指定してください。"
    );
  }

  // Use the declaration's namespace, then project the resolved statement
  // through the particular instance. Private paths never become root exports.
  function geometry(piece: Piece, value: string, key: string): ComputedGeometryValue {
    const panel = piece.panel;
    const source = panel.declaration;
    const context = panel.documentId && doc.moduleRuntimeContext?.documentFor(panel.documentId);
    const statements = context?.statements ?? doc.statements;
    const namespace = context?.sourceLexicalNamespace ?? doc.sourceLexicalNamespace;
    const index = statements.indexOf(source);
    const parsed = parseDslSourceReference(value);
    const ref =
      parseDslAuthoredGeometryOperandReference(value) ??
      (parsed.kind === "valid" && !parsed.reference.postfix?.length ? parsed.reference : undefined);
    const invalid = () => Error(where(source, key) + " の「" + value + "」を評価済みの図形に解決できません。");
    if (!ref || ref.occurrenceRange || !namespace || index < 0) throw invalid();
    const found = resolveSourceLexicalPath(namespace, index, ref.path, { authoredRolePath: true });
    if (found.kind !== "resolved") throw invalid();
    const decl = found.declaration;
    function project(g: ComputedGeometryValue, property?: string | null): ComputedGeometryValue {
      if (!property) return g;
      if (g.kind === "point" || (property !== "start" && property !== "end")) throw invalid();
      const endpoint =
        property === "start"
          ? g.kind === "bezierCurve"
            ? g.segments[0]?.start
            : g.start
          : g.kind === "bezierCurve"
            ? g.segments.at(-1)?.end
            : g.end;
      if (!endpoint) throw invalid();
      return { kind: "point", x: endpoint.x, y: endpoint.y };
    }
    const instanceId = panel.instanceId;
    let statementId = decl.statementId,
      at = decl.statementIndex;
    const member = ref.postfix?.[0];
    if (member?.kind === "member") {
      if (decl.statement.kind === "extract") {
        at = statements.findIndex(
          (s) => s.kind === "element" && s.extractPart?.declarationIndex === at && s.name === member.name
        );
        const part = (context?.statementIdByStatementIndex ?? doc.statementMap.statementIdByStatementIndex)?.get(at);
        if (!part || at < 0) throw invalid();
        statementId = part;
      } else {
        if (instanceId || decl.statement.kind !== "moduleInstance") throw invalid();
        // A public operand may select a point or an earlier stage of a private
        // path. Resolve the exported value before applying caller projections.
        const receiver = doc.moduleSemanticAnalysis?.instancesByStatementId.get(statementId);
        if (!receiver || (doc.moduleRuntimeContext && !receiver.identity)) throw invalid();
        const binding = doc.moduleGeometryRuntime?.resolvePublishedGeometryInput?.(
          {
            instanceStatementId: receiver.statementId,
            instanceIdentity: receiver.identity,
            exportName: member.name
          },
          []
        );
        if (!binding || binding.exported.sourceSlot?.conditionalPoint) throw invalid();
        const { input, exported } = binding;
        if (input.kind !== "drawable" && input.kind !== "geometryValue") throw invalid();
        const geometry =
          input.kind === "drawable"
            ? runtimeDrawableAtStage(result, input.elementId, input.stagePath)
            : result.computedGeometryValues?.get(geometryValueOccurrenceKey(input.occurrence))?.value;
        if (!geometry || geometry.kind === "text" || geometry.kind === "image") throw invalid();
        const published = project(geometry, input.pointKey);
        if ((published.kind === "point") !== (exported.interfaceType === "point")) throw invalid();
        return project(published, ref.property);
      }
    }
    const instance = instanceId ? doc.moduleSemanticAnalysis?.instancesByStatementId.get(instanceId) : undefined;
    if (instanceId && !instance) throw invalid();
    const path = instance
      ? (doc.moduleRuntimeContext?.runtimePathForInstance([], instance) ?? [instance.statementId])
      : [];
    const immutable = result.computedGeometryValues?.get(
      geometryValueOccurrenceKey({ sourceStatementId: statementId, instancePath: path })
    );
    const owners = instance
      ? [...(doc.moduleMaterialization?.originByRuntimeElementId ?? [])].filter(([, origin]) => {
          const actual = origin.runtimeInstancePath ?? origin.instancePath;
          return (
            origin.kind === "moduleBody" &&
            origin.sourceStatementId === statementId &&
            actual.length === path.length &&
            path.every((part, i) => part === actual[i])
          );
        })
      : [];
    const ownerId = !instance
      ? doc.statementMap.elementIdByStatementIndex.get(at)
      : owners.length === 1
        ? owners[0][0]
        : undefined;
    // A local panel captures the prefix in its own document.
    const useStatementIndex = index;
    const g = !ownerId
      ? immutable?.value
      : runtimeDrawableAtStage(
          result,
          ownerId,
          resolveTransformationStageSelection({
            ownerId,
            members: [],
            useStatementIndex,
            recipes: doc.runtimeTransformationRecipes ?? doc.transformationRecipes ?? []
          }).stagePath
        );
    if (!g || g.kind === "image" || g.kind === "text") throw invalid();
    return project(g, ref.property);
  }
  return { field, number, choice, rgb, geometry, where };
}
