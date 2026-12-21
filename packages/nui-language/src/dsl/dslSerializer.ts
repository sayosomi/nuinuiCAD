import { numericValueExpression } from "../geometry/numericExpressions";
import {
  createElementNameContext,
  elementQualifiedNameParts,
  resolveElementName
} from "../model/elementNames";
import type {
  CadElement,
  ElementId,
  LineEndpointReference,
  NumericValue,
  PointAnchor
} from "../types/geometry";
import type { GeometryInputTarget } from "../model/cadDocumentTypes";
import { formatNumericValueForDsl } from "./dslExpressionFormat";
import { formatDslModelIdToken, formatDslReferencePath } from "./dslReferenceTokens";
import { serializeElementStatementBlock, type SerializedStatement } from "./dslSerializeElement";
import type { DslStatement } from "./dslTypes";
import { DSL_INDENT, formatDslName, isAuthoredDslName } from "./dslTokens";
import type { TransformationRecipe } from "./transformationRecipes";

/** Formats one source-owned extract declaration. Callers patch that statement;
 * projected drawable members never become separately serialized `path from`s. */
export const serializeExtractDeclaration = (
  statement: Extract<DslStatement, { kind: "extract" }>, indent = ""
): string => {
  const modifiers = (names: readonly string[] | undefined) => names?.length ? `[${names.map(formatDslName).join(", ")}]` : "";
  const head = (name: string, names: readonly string[] | undefined, layer: string | undefined) =>
    `${formatDslName(name)}${modifiers(names)}${layer ? ` in ${formatDslName(layer)}` : ""}`;
  const source = statement.attrs.find(attr => attr.key === "source")?.value ?? "";
  const args = statement.declaration === "extract"
    ? [{ key: "source", value: source }]
    : statement.attrs.filter(attr => !["parts", "enabled", "visible"].includes(attr.key));
  const gates = statement.attrs.filter(attr => attr.key === "enabled" || attr.key === "visible");
  return [
    `${indent}${statement.declaration} ${head(statement.name, statement.modifierNames, statement.layerReference)}(`,
    ...args.map(arg => `${indent}${DSL_INDENT}${arg.key}: ${arg.value},`),
    `${indent}${DSL_INDENT}parts: [`,
    ...statement.parts.map(part => `${indent}${DSL_INDENT.repeat(2)}${head(part.name, part.modifierNames, part.layerReference)}: ${part.kind === "interval" ? `${part.left}..${part.right}` : part.source},`),
    `${indent}${DSL_INDENT}],`,
    ...gates.map(attr => `${indent}${DSL_INDENT}${attr.key}: ${attr.value},`),
    `${indent})`
  ].join("\n");
};

// 要素→DSL文の変換は、参照の書き方(生ID || 解決可能な名前トークン)を
// DslSerializerRefs として注入する。正準経路(dslDocument.ts の文書グラマーと
// textPatch.ts の行パッチ)は名前トークン解決の documentDslRefs を使う。
// serializeElementsToDsl は生ID参照のフラット書き出しで、現在は決定的な
// 出力が欲しいテストフィクスチャ・ゴールデン比較専用。
export type DslSerializerRefs = {
  token: (id: ElementId, source: CadElement) => string;
  anchor: (value: PointAnchor | null | undefined, source: CadElement) => string;
  endpoint: (value: LineEndpointReference, source: CadElement) => string;
  numeric: (value: NumericValue, source: CadElement) => string;
  name: (element: CadElement) => string;
  geometryInputSource: (element: CadElement, parameterKey: string) => string | undefined;
  /** Canonical document output marks modeled choice values; fixture output keeps its historical spelling. */
  choiceValue?: (value: string) => string;
  /** Lets the document grammar use bare layer names while flat fixtures retain their v2 form. */
  layerReference?: (name: string) => string;
  /** Source-owned layer data used only when canonicalizing an existing source-backed model. */
  layerMembership?: (element: CadElement) => DslLayerMembershipForSerialization | undefined;
  layerDeclarationLinesForGroup?: (element: CadElement) => readonly string[];
  includeRecordIds: boolean;
  stagedAuthoredEndpoints?: true;
};

export type DslLayerMembershipForSerialization = {
  layerIdentity: string;
  layerName: string;
  explicit: boolean;
};

type GeometryInputTargetsByElementId = ReadonlyMap<
  ElementId,
  ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>
>;

const geometryInputSourceText = (
  targets: GeometryInputTargetsByElementId | undefined,
  element: CadElement,
  parameterKey: string
): string | undefined => {
  const value = targets?.get(element.id)?.get(parameterKey);
  const target = Array.isArray(value) ? value[0] : value;
  return target && "sourceText" in target ? target.sourceText : undefined;
};

const endpointSuffix = (key: string, stagedAuthoredEndpoints?: true) =>
  `${stagedAuthoredEndpoints && (key === "start" || key === "end" || key === "center") ? "#" : "."}${key}`;

const flatAnchor = (value: PointAnchor | null | undefined, stagedAuthoredEndpoints?: true) => {
  if (!value) return "none";
  if (value.mode === "reference") return sourceToken(value.pointId);
  if (value.mode === "derived") return `${sourceToken(value.elementId)}${endpointSuffix(value.pointKey, stagedAuthoredEndpoints)}`;
  if (value.mode === "geometryValue") return "none";
  return `(${numericValueExpression(value.x)}, ${numericValueExpression(value.y)})`;
};

const sourceToken = formatDslModelIdToken;

export const flatRefs = (
  geometryInputTargetsByElementId?: GeometryInputTargetsByElementId,
  layerMembershipsByElementId?: ReadonlyMap<ElementId, DslLayerMembershipForSerialization>,
  stagedAuthoredEndpoints?: true
): DslSerializerRefs => ({
  token: (id) => sourceToken(id),
  anchor: (value) => flatAnchor(value, stagedAuthoredEndpoints),
  endpoint: (value) => `${sourceToken(value.lineId)}${endpointSuffix(value.endpointKey, stagedAuthoredEndpoints)}`,
  stagedAuthoredEndpoints,
  numeric: (value) => numericValueExpression(value),
  name: (element) => {
    const authored = element.name || element.id;
    return isAuthoredDslName(authored) ? formatDslName(authored) : "";
  },
  geometryInputSource: (element, parameterKey) => geometryInputSourceText(geometryInputTargetsByElementId, element, parameterKey),
  layerMembership: (element) => layerMembershipsByElementId?.get(element.id),
  includeRecordIds: true
});

// 文書グラマー用: 参照を解決可能な名前トークンで書き、id= / parent= /
// branch= を出力しない(構造は後続のブロックシリアライザが担う)。
// 参照先が無名・消滅している場合は生IDトークンのまま出力し、決して例外を
// 投げない(再パース時に明示的な依存診断になる)。
export const documentDslRefs = (
  elements: CadElement[],
  geometryInputTargetsByElementId?: GeometryInputTargetsByElementId,
  layerMembershipsByElementId?: ReadonlyMap<ElementId, DslLayerMembershipForSerialization>,
  layerDeclarationLinesByGroupId?: ReadonlyMap<ElementId, readonly string[]>,
  stagedAuthoredEndpoints?: true
): DslSerializerRefs => {
  const nameContext = createElementNameContext(elements);
  const elementsById = nameContext.elementsById;
  const token = (id: ElementId, source: CadElement) => {
    const canonicalId = id.startsWith("@") ? id.slice(1) : id;
    const target = elementsById.get(canonicalId);
    if (!target || !target.name.trim()) return formatDslModelIdToken(canonicalId);
    const qualifiedParts = elementQualifiedNameParts(target, elements, nameContext);
    const candidates = [
      formatDslName(target.name),
      formatDslReferencePath({ absolute: false, segments: qualifiedParts }),
      formatDslReferencePath({ absolute: true, segments: qualifiedParts })
    ];
    for (const candidate of candidates) {
      const resolution = resolveElementName({ token: candidate, elements, currentElement: source, context: nameContext });
      if (resolution.status === "resolved" && resolution.element.id === canonicalId) return candidate;
    }
    return formatDslModelIdToken(canonicalId);
  };
  const numeric = (value: NumericValue, source: CadElement) =>
      formatNumericValueForDsl(value, elements, source, nameContext, stagedAuthoredEndpoints);
  return {
    token,
    anchor: (value, source) => {
      if (!value) return "none";
      if (value.mode === "reference") return token(value.pointId, source);
      if (value.mode === "derived") return `${token(value.elementId, source)}${endpointSuffix(value.pointKey, stagedAuthoredEndpoints)}`;
      if (value.mode === "geometryValue") return "none";
      return `(${numeric(value.x, source)}, ${numeric(value.y, source)})`;
    },
    endpoint: (value, source) => `${token(value.lineId, source)}${endpointSuffix(value.endpointKey, stagedAuthoredEndpoints)}`,
    stagedAuthoredEndpoints,
    numeric,
    choiceValue: (value) => `@${formatDslName(value.startsWith("@") ? value.slice(1) : value)}`,
    layerReference: formatDslName,
    geometryInputSource: (element, parameterKey) => geometryInputSourceText(geometryInputTargetsByElementId, element, parameterKey),
    layerMembership: (element) => layerMembershipsByElementId?.get(element.id),
    layerDeclarationLinesForGroup: (element) => layerDeclarationLinesByGroupId?.get(element.id) ?? [],
    // 無名要素は名前トークンを一切出力しない(空文字列)。ID
    // フォールバックは「参照される側」(token関数)のみの役割で、
    // 「文自身の名前」には適用しない — さもないと無名要素が
    // 「IDという名前を持つ要素」として再パースされてしまう。
    name: (element) => (element.name.trim() ? formatDslName(element.name) : ""),
    includeRecordIds: false
  };
};

/** SerializedStatement を実物理行群へ整形する(header / 引数行 / close)。
 * `indent` は header/close 行の基底インデント。引数行は `indent + DSL_INDENT`。 */
export const serializedStatementLines = (statement: SerializedStatement, indent: string): string[] =>
  statement.close
    ? [
        `${indent}${statement.header}`,
        ...statement.args.map((arg) =>
          `${indent}${DSL_INDENT}${arg.text}${statement.argumentSeparator === "comma" ? "," : ""}`
        ),
        `${indent}${statement.close}`
      ]
    : [`${indent}${statement.header}`];

const transformationOperationArgs = (
  recipe: TransformationRecipe,
  refs: DslSerializerRefs = flatRefs(),
  source: CadElement = { id: "transformation", name: "transformation", type: "group", activity: "visible" }
): Array<{ key: string; text: string }> => {
  const operation = recipe.operation;
  const args: Array<{ key: string; text: string }> = [];
  const numeric = (value: NumericValue) => refs.numeric(value, source);
  const anchor = (value: PointAnchor | null | undefined) => refs.anchor(value, source);
  if (operation.kind === "edge") args.push({ key: "index", text: `index: ${numeric(operation.intersectionIndex)}` });
  if (operation.kind === "extend") args.push({ key: "to", text: `to: ${anchor(operation.point)}` });
  if (operation.kind === "move") {
    args.push({ key: "from", text: `from: ${anchor(operation.startPoint)}` });
    if (operation.endPoint !== undefined) args.push({ key: "to", text: `to: ${anchor(operation.endPoint)}` });
    args.push({ key: "scale", text: `scale: ${numeric(operation.scale)}` });
    args.push({ key: "angleDeg", text: `angleDeg: ${numeric(operation.angleDeg)}` });
    args.push({ key: "mirrorX", text: `mirrorX: ${operation.mirrorX}` });
  }
  if (operation.kind === "mirrorMove") {
    args.push({ key: "axis1", text: `axis1: ${anchor(operation.axisPoint1)}` });
    args.push({ key: "axis2", text: `axis2: ${anchor(operation.axisPoint2)}` });
  }
  if (!recipe.enabled) args.push({ key: "enabled", text: "enabled: false" });
  return args;
};

/** Serialize a declarative recipe with selectors in its header. */
export const serializeTransformationRecipeLines = (
  recipe: TransformationRecipe,
  indent = "",
  refs: DslSerializerRefs = flatRefs(),
  source?: CadElement
): string[] => {
  const targets = recipe.targets.map(target => {
    const key = target.endpointKey;
    const previous = key && `.${key}`;
    return refs.stagedAuthoredEndpoints && key && previous && target.canonical.endsWith(previous)
      ? target.canonical.slice(0, -previous.length) + endpointSuffix(key, true)
      : target.canonical;
  });
  const targetText = targets.length > 1 ? `[${targets.join(", ")}]` : (targets[0] ?? "");
  return serializedStatementLines({
    header: `${recipe.construction} ${targetText} (`,
    args: transformationOperationArgs(recipe, refs, source),
    close: ")",
    argumentSeparator: "comma"
  }, indent);
};

// 生ID参照のフラット書き出し(決定的な出力が欲しいテストフィクスチャ・
// ゴールデン比較専用)。グループ/if/for のブレース構造(子の入れ子)は
// 出力しない — 階層は id=/parent=/branch= のフラット属性で表現する。
export const serializeElementsToDsl = (
  elements: CadElement[]
) => {
  // Test-fixture-only helper predating version-aware output; always v2 flat form.
  const refs = flatRefs();
  return [
    ...elements.flatMap((element) => serializedStatementLines(serializeElementStatementBlock(element, refs), ""))
  ].join("\n");
};
