import { moduleQualifiedOwnerFor } from "./moduleTransformationOwner";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { StatementIdentity } from "../document/statementIdentity";
import { isPreflightOptionalModuleFillConst, isPreflightStyleModuleParameter, projectModuleStylePaints, recordStylePaintFailureMessage, resolveRecordStylePaint, resolveStyleModuleParameter, type DependentStylePaint } from "./dslModuleStyleParameterResolution";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import { isContainerElementType } from "../model/containers";
import { elementTypesWithoutOwnDrawableGeometry } from "../model/elementActivity";
import { authoredNumericLiteralParts } from "./dslNumericLiteralMetadata";
import { independentCompilerDiagnostics, type IndependentDiagnosticContext } from "./independentCompilerDiagnostics";
import { createExampleDrawingStyleResolver, enclosingExampleIndex, exampleAllowsTransformationOwner } from "./exampleSourceProjection";
import { makeNumericExpression, normalizeNumericExpressionInput } from "../geometry/numericExpressions";
import { lowerNumericLiteralMetadata, numericLiteralSourceProjection } from "../scalars/expressionTokenizer";
import { tokenize } from "../geometry/numericExpressionParser";
import { createCadElement } from "../model/elementFactory";
import { isLineLikeElement, isPointElement } from "../model/pointAnchors";
import type { ElementNameContext } from "../model/elementNames";
import { resolveElementNamePath } from "../model/elementNames";
import type {
  CadElement,
  CadElementType,
  DrawingModifierProperties,
  DrawingModifierDefinition,
  ElementId,
  Layout,
  LayoutOrigin,
  LayoutPlacement,
  NumericValue,
  PointAnchor,
  PrintOutput,
  OutputLayerSelector,
  SvgOutput
} from "../types/geometry";
import { applyArgs, createDefaultIntermediateId, type DslGeometryResolverOverrides } from "./dslApplyArgs";
import { MISSING_ATTRIBUTE_VALUE_CODE, scanDslNesting, type ScannedArg } from "./dslArgScanner";
import { coordinateComponent } from "./dslParameterSpanScanner";
import { constructionFor, type DslConstructionSpec } from "./dslConstructions";
import { isCompilableDslStatement, isInUnloweredModuleSubtree, type DslStatementInclusion } from "./dslCompilationGuard";
import { isElementDslStatement, parseDsl, parseDslSnapshot, isTransformationAuthoringDiagnostic } from "./dslParser";
import { createNameIndex, resolveAnchor as resolveAnchorFromDsl, resolveId, type NameIndex } from "./dslReferences";
import { formatDslReferencePath, parseDslReferenceToken, parseDslAuthoredConstructionInputReference, parseDslAuthoredGeometryOperandReference, parseDslAuthoredTransformationTarget, parseDslSourceReference, parseDslSourceReferenceAt, type DslSourceReference } from "./dslReferenceTokens";
import { DEFAULT_SOURCE_LAYER_ID, sourceStyleIdentity, sourceStyleIdsForStatement, resolveAuthoredSourceGeometryDeclaration, resolveSourceLexicalDeclaration, resolveSourceLexicalPath, resolveSourceLexicalPathSegments, resolveSourceOutputLayerPath, resolveSourcePublicLayer, resolveSourcePublicStyleColorConst, resolveSourceStylePaletteReceiver, sourcePublicLayerSelectionIdentity, type SourceLexicalDeclaration, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type {
  CompileDslContext,
  CompileDslResult,
  DslAttribute,
  DslDiagnostic,
  DslModifierProperty,
  DslSpan,
  DslStatement
} from "./dslTypes";
import { modifierAutoContrastCall, isModifierColorProperty, modifierConstExpectedType, modifierConstReference, modifierConstScalarSource, modifierPublicColorReference, modifierPublicScalarSource, parseModifierConstLiteral } from "./dslModifierAuthoring";
import { isDslOptionalValueType, scalarTypeOfDslValueType } from "./dslValueTypes";
import { isAuthoredDslName, unquoteDslString } from "./dslTokens";
import type { DslMajorVersion } from "./dslVersion";
import { materializeModuleExecution, type ModuleMaterialization } from "./moduleMaterialization";
import { buildModuleGeometryRuntime } from "./moduleGeometryRuntime";
import { moduleRuntimeGeometryKindOf } from "./moduleGeometryInterfaces";
import { resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { compileMaterializedExecution, graphRootBezierKnotOwner } from "./moduleExecutionCompiler";
import type { TransformationOperation, TransformationRecipe, TransformationStageDeclaration, TransformationTargetSelector } from "./transformationRecipes";
import { transformationElementType, transformationPrefixName, resolveTransformationStageSelection } from "./transformationRecipes";
import { isKnownNumericComputedGeometryProperty } from "../geometry/numericGeometryProperties";
import { encodeIdentityTuple } from "../document/identityTuple";
import { normalizePlaceMirrorValue, placeMirrorAttrKey, placeMirrorValues, printOrientationValues, printPaperOptions, printPaperValues } from "./dslPrintLayoutAttributes";

const attr = (attrs: DslAttribute[], key: string) =>
  attrs.find((item) => item.key === key)?.value;

// name: 引数の生値は(P2/P3のscanCallArgsが)quoteを含んだ生スライスで返るため、
// 設定文(color/role/view/layout/print/svg)の name 属性はここで明示的に unquote する
// (要素側の text kind パラメータは dslApplyArgs.ts 側で既に unquote 済み)。

export const statementTypeOf = (statement: DslStatement): CadElementType => {
  if (statement.kind === "element") return statement.type ?? "group";
  return statement.kind as CadElementType;
};

type DiagnosticParameters = Readonly<Record<string, string | number | boolean>>;

const diagnostic = (
  line: number,
  message: string,
  code?: string,
  parameters?: DiagnosticParameters
): DslDiagnostic => ({
  severity: "error",
  line,
  column: 1,
  message,
  ...(code ? {
    code,
    presentation: {
      key: `diagnostic.${code}`,
      ...(parameters ? { parameters } : {})
    }
  } : {})
});

const warning = (
  line: number,
  message: string,
  code?: string,
  parameters?: DiagnosticParameters
): DslDiagnostic => ({
  severity: "warning",
  line,
  column: 1,
  message,
  ...(code ? {
    code,
    presentation: {
      key: `diagnostic.${code}`,
      ...(parameters ? { parameters } : {})
    }
  } : {})
});

const modifierPropertiesFrom = (
  statement: Extract<DslStatement, { kind: "modifierDefinition" }>
): DrawingModifierProperties => ({
  ...(statement.visible !== null ? { visible: statement.visible } : {}),
  ...(statement.widthPx !== null ? { widthPx: statement.widthPx } : {}),
  ...(statement.lineType ? { lineType: statement.lineType } : {}),
  ...(statement.color ? { color: statement.color } : {}),
  ...(statement.fill ? { fill: statement.fill } : {}),
  ...(statement.background ? { background: statement.background } : {}),
  ...(statement.fillOpacity !== null ? { fillOpacity: statement.fillOpacity } : {})
});

const isTopLevelModifierDefinition = (
  statement: DslStatement
): statement is Extract<DslStatement, { kind: "modifierDefinition" }> =>
  statement.kind === "modifierDefinition" && !statement.enclosing;

const modifierDefinitionsFromStatements = (
  statements: readonly DslStatement[],
  sourceNamespace: SourceLexicalNamespaceIndex | undefined,
  diagnostics: DslDiagnostic[],
  documentId?: DocumentId,
  moduleAnalysis?: CompileDslContext["moduleSemanticAnalysis"],
  runtime?: CompileDslContext["moduleRuntimeContext"],
  stableIds?: ReadonlyMap<number, StatementIdentity>,
  dependentStyles?: DependentStylePaint[]
): DrawingModifierDefinition[] => {
  let propertyIndices: Map<DslModifierProperty, number> | undefined;
  const declarations = new Map(sourceNamespace?.styleDeclarations.map(declaration => [declaration.statementIndex, declaration]));
  const scalarPaintSites = new Set(moduleAnalysis?.stylePaintSites?.flatMap(site =>
    site.expression.ast.kind === "reference" ? [site.statementIndex] : []));
  const dependentOwners = new Map(moduleAnalysis?.stylePaintSites?.flatMap(site =>
    site.ownerDefinitionStatementId ? [[site.ownerStatementId, site.ownerDefinitionStatementId] as const] : []));
  return statements.flatMap((statement, ownerIndex) => {
    if (statement.kind !== "modifierDefinition") return [];
    const declaration = declarations.get(ownerIndex);
    if (sourceNamespace ? !declaration : !isTopLevelModifierDefinition(statement)) return [];
    const properties = modifierPropertiesFrom(statement);
    // The structural compile runs before the document builds its canonical
    // lexical namespace. Resolve only in the namespace-backed pass.
    if (!sourceNamespace) return [{ name: statement.name, ...properties }];
    const seen = new Set<string>();
    const dependentColors: Array<DependentStylePaint["colors"][number]> = [];
    const scalarSources: NonNullable<DrawingModifierDefinition["scalarSources"]> = {};
    let deferredPaint = false;
    for (const property of statement.properties) {
      if (seen.has(property.key)) continue;
      seen.add(property.key);
      if ((property.key === "color" || property.key === "fill") && scalarPaintSites.size) {
        propertyIndices ??= new Map(statements.flatMap((s, i) =>
          s.kind === "modifierProperty" ? [[s.property, i] as const] : []));
        const index = propertyIndices.get(property);
        if (index !== undefined && scalarPaintSites.has(index)) continue;
      }
      const autoContrast = modifierAutoContrastCall(property.key, property.value);
      const argument = autoContrast?.kind === "argument" ? autoContrast.operand : undefined;
      const sourceValue = autoContrast?.kind === "argument" ? autoContrast.text : property.value;
      const publicColor = modifierPublicColorReference(property.key, sourceValue, true);
      const name = publicColor ? sourceValue.trim()
        : autoContrast ? (argument?.kind === "reference" && !argument.localArgumentDotSpan ? argument.name : null)
          : modifierConstReference(property.key, sourceValue);
      if (!name && !autoContrast) continue;
      propertyIndices ??= new Map(statements.flatMap((candidate, index) =>
        candidate.kind === "modifierProperty" ? [[candidate.property, index] as const] : []
      ));
      const useIndex = propertyIndices.get(property);
      if (useIndex === undefined) continue;
      const use = statements[useIndex]!;
      const report = (code: string, message: string, definitionOwned = false, severity: DslDiagnostic["severity"] = "error") => {
        const presentationCode = code === "style-public-color-reference-unavailable" ? "style-const-unresolved" : code;
        const base = { ...diagnostic(use.line, message, presentationCode, { name: name ?? sourceValue, property: property.key }), code, severity };
        const logicalSpan = argument ? {
          start: property.valueSpan.start + argument.span.start,
          end: property.valueSpan.start + argument.span.end
        } : property.valueSpan;
        if (!publicColor && !definitionOwned && !autoContrast) {
          diagnostics.push({ ...base, statementIndex: useIndex, logicalSpan });
          return;
        }
        const span = argument ? use.payloadPhysicalSpans?.autoContrastArgument : use.payloadPhysicalSpans?.value;
        const owner = runtime?.documentFor(documentId);
        if (owner?.sourceIdentity.kind === "dependency-saved") {
          // Keep the saved owner and exact token without letting a root editor
          // interpret offsets from a different source.
          const range = span?.segments.length === 1 ? span.segments[0] : undefined;
          diagnostics.push({ ...base, exactSpanOnly: true,
            ...(range ? { location: { source: owner.sourceIdentity, range } } : {}) });
          return;
        }
        diagnostics.push({ ...base, exactSpanOnly: true,
          ...(span ? { physicalSpan: span, sourceRevision: span.sourceRevision } : {}) });
      };
      const applyAutoContrast = (foreground: string) => {
        properties.background = { kind: "autoContrast", foreground };
        if (!/^#[\da-f]{6}$/i.test(foreground)) {
          report("style-auto-contrast-non-color", "autoContrast の引数が #RRGGBB ではないため、描画先の背景色を使います。", false, "warning");
        }
      };
      if (autoContrast?.kind === "invalid") {
        report("style-auto-contrast-invalid", "autoContrast には位置指定の string 引数を一つ指定してください。");
        continue;
      }
      if (argument?.kind === "stringLiteral") {
        applyAutoContrast(argument.value);
        continue;
      }
      if (!name) {
        report("style-auto-contrast-invalid-argument", "autoContrast には string のリテラルまたは対応する string 参照を指定してください。");
        continue;
      }
      if (!publicColor && isModifierColorProperty(property.key) &&
          !moduleAnalysis && stableIds &&
          (isPreflightStyleModuleParameter(sourceNamespace, stableIds, statements, ownerIndex, name) ||
            (property.key === "fill" && isPreflightOptionalModuleFillConst(sourceNamespace, ownerIndex, name)))) {
        deferredPaint = true;
        continue;
      }
      if (!publicColor && isModifierColorProperty(property.key) &&
          moduleAnalysis && stableIds && dependentStyles) {
        const proof = resolveStyleModuleParameter(sourceNamespace, stableIds, moduleAnalysis, ownerIndex, name);
        if (proof.kind === "parameter") {
          dependentColors.push({ key: property.key, property, slot: proof.slot, ...(autoContrast ? { autoContrast: true } : {}) });
          continue;
        }
        if (proof.kind === "invalidType" || proof.kind === "iteration") {
          report("style-const-invalid-type", `style の ${property.key} には optional ではない string 型の引数が必要です。`, true);
          continue;
        }
      }
      if (publicColor && isModifierColorProperty(property.key)) {
        const record = resolveRecordStylePaint(property.key, sourceValue, sourceNamespace, ownerIndex, moduleAnalysis, runtime,
          undefined, autoContrast !== null);
        if (record?.kind === "fixed" || record?.kind === "autoContrast") {
          if (record.kind === "autoContrast") applyAutoContrast(record.foreground);
          else properties[property.key] = record.color;
          scalarSources[property.key] = record.source;
          continue;
        }
        if (record?.kind === "refused") {
          report(!moduleAnalysis && record.reason === "style-const-unresolved" ? "style-public-color-reference-unavailable" : record.reason,
            recordStylePaintFailureMessage(record.reason));
          continue;
        }
      }
      if (publicColor && !moduleAnalysis) {
        report("style-public-color-reference-unavailable", `style の公開定数「${name}」をこのスコープで解決できません。`);
        continue;
      }
      const palette = publicColor && moduleAnalysis && resolveSourceStylePaletteReceiver(
        sourceNamespace, ownerIndex, publicColor.receiver.path, moduleAnalysis, runtime
      );
      const publicProof = publicColor && palette && resolveSourcePublicStyleColorConst(sourceNamespace, palette, publicColor.member.name);
      const localProof = publicColor ? null : resolveSourceLexicalDeclaration(sourceNamespace, ownerIndex, name);
      const local = localProof?.kind === "resolved" ? localProof.declaration : undefined;
      const declaration = publicProof ? publicProof.backing.statement : local?.statement;
      if (!declaration) {
        report("style-const-unresolved", `style の定数「${name}」をこのスコープで解決できません。`);
        continue;
      }
      const type = modifierConstExpectedType(property.key);
      if (declaration.kind !== "typedDeclaration" || (autoContrast && (declaration.bindingKind !== "const" || isDslOptionalValueType(declaration.valueType))) ||
          scalarTypeOfDslValueType(declaration.valueType)?.kind !== type) {
        report("style-const-invalid-type", `style の ${property.key} には ${type} 型の const「${name}」が必要です。`);
        continue;
      }
      if (autoContrast) {
        const text = declaration.initializer;
        const parsed = parseScalarExpression(text, { start: 0, end: text.length });
        if (parsed.diagnostics.length || parsed.ast?.kind !== "stringLiteral") {
          report("style-const-not-literal", `autoContrast の定数「${name}」には string リテラルを指定してください。`);
          continue;
        }
        applyAutoContrast(parsed.ast.value);
        continue;
      }
      const literal = parseModifierConstLiteral(property.key, declaration.initializer);
      if (literal.kind !== "error") {
        const source = publicProof
          ? modifierPublicScalarSource(publicProof.documentId, publicProof.slot.blockStatementId,
            publicProof.slot.entryIndex, publicProof.slot.name)
          : local && modifierConstScalarSource(documentId, local.statementId, declaration.name);
        const key = property.key === "width" ? "widthPx" : property.key;
        if (source && (isModifierColorProperty(key) || key === "widthPx" || key === "fillOpacity")) scalarSources[key] = source;
      }
      if (literal.kind === "error") {
        report(literal.code, `style の定数「${name}」は ${literal.message}`);
      } else if (literal.kind === "fixed") {
        if (isModifierColorProperty(property.key)) properties[property.key] = literal.color;
      } else {
        if (property.key === "width") properties.widthPx = literal.value;
        else properties.fillOpacity = literal.value;
      }
    }
    const base = { name: statement.name, sourceIdentity: sourceStyleIdentity(declaration!.statementId, documentId), ...properties,
      ...(Object.keys(scalarSources).length ? { scalarSources } : {}) };
    const ownerDefinitionStatementId = dependentColors[0]?.slot.definition.statementId ??
      dependentOwners.get(declaration!.statementId);
    if (ownerDefinitionStatementId && dependentStyles) {
      dependentStyles.push({ base, documentId, ownerDefinitionStatementId, colors: dependentColors });
      return [];
    }
    return deferredPaint ? [] : [base];
  });
};

const booleanValue = (value: string) =>
  ["true", "1", "yes", "on"].includes(value.toLowerCase())
    ? true
    : ["false", "0", "no", "off"].includes(value.toLowerCase())
      ? false
      : null;

const coordinatePair = (value: string) => {
  const source = value.trim();
  const span = { start: 0, end: source.length };
  const x = coordinateComponent(source, span, "x");
  const y = coordinateComponent(source, span, "y");
  return x && y ? { x: source.slice(x.start, x.end), y: source.slice(y.start, y.end) } : null;
};

type NumericLiteral = { value: number; finite: boolean };

const numericLiteral = (source: string): NumericLiteral | null => {
  const literal = authoredNumericLiteralParts(source.trim());
  if (!literal) return null;
  const number = Number(literal.raw);
  return { value: number, finite: Number.isFinite(number) };
};

const normalizedNumeric = (source: string, elements: readonly CadElement[], nameContext: ElementNameContext) =>
  makeNumericExpression(normalizeNumericExpressionInput(source, [...elements], undefined, nameContext));

const normalizedTransformationNumeric = (
  source: string,
  elements: readonly CadElement[],
  nameContext: ElementNameContext,
  stageDeclarations: ReadonlySet<string>,
  statementIndex: number,
  stagedAuthoredEndpoint?: true
) => {
  // A role-bearing operand is proved by the typed recipe-slot compiler.
  // Passing its text through the legacy tokenizer can fabricate an ElementId.
  if (stagedAuthoredEndpoint && source.includes("#")) return makeNumericExpression(source);
  const normalized = normalizeNumericExpressionInput(source, [...elements], undefined, nameContext);
  const value = makeNumericExpression(normalized);
  if (typeof value !== "object") return value;
  const resolvedReferences = (() => {
    try {
      return tokenize(normalized)
        .filter((token): token is Extract<ReturnType<typeof tokenize>[number], { type: "reference" }> => token.type === "reference")
        .map((reference) => {
          const members = reference.property?.split(".") ?? [];
          const selection = prefixSelectionFromDeclarations(stageDeclarations, reference.elementId, members, statementIndex);
          const stagePath = selection.stagePath;
          const property = selection.propertyPath;
          return { elementId: reference.elementId, ...(property.length ? { property: property.join(".") } : {}), stagePath };
        });
    } catch {
      return [];
    }
  })();
  return { ...value, resolvedReferences };
};

const sourceReferencePath = (token: string, line: number, diagnostics: DslDiagnostic[]) => {
  const parsed = parseDslSourceReference(token);
  if (parsed.kind !== "valid" || parsed.reference.property || parsed.reference.occurrenceIndex !== null) {
    diagnostics.push(diagnostic(
      line,
      `参照が不正です: ${token}`,
      "invalid-source-reference",
      { reference: token }
    ));
    return null;
  }
  return parseDslReferenceToken(parsed.reference.pathText);
};

const sourceDeclarationFor = (
  token: string,
  statementIndex: number,
  expected: readonly string[],
  sourceNamespace: SourceLexicalNamespaceIndex | undefined,
  line: number,
  diagnostics: DslDiagnostic[]
) => {
  const path = sourceReferencePath(token, line, diagnostics);
  if (!path || !sourceNamespace) return null;
  const resolved = resolveSourceLexicalPathSegments(sourceNamespace, statementIndex, path);
  if (resolved.lookup.kind !== "resolved") {
    if (resolved.lookup.kind === "forward") {
      diagnostics.push(diagnostic(
        line,
        `参照先「${token}」はこの位置より後で宣言されています。`,
        "source-reference-forward",
        { reference: token }
      ));
    } else if (resolved.lookup.kind === "ambiguous") {
      diagnostics.push(diagnostic(
        line,
        `参照が曖昧です: ${token}`,
        "source-reference-ambiguous",
        { reference: token }
      ));
    } else if (resolved.lookup.kind === "invalidTraversal") {
      diagnostics.push(diagnostic(
        line,
        `参照先「${token}」はこの種類の宣言を辿れません。`,
        "source-reference-invalid-traversal",
        { reference: token }
      ));
    } else {
      diagnostics.push(diagnostic(
        line,
        `未定義の参照です: ${token}`,
        "source-reference-undefined",
        { reference: token }
      ));
    }
    return null;
  }
  if (!expected.includes(resolved.lookup.declaration.kind)) {
    diagnostics.push(diagnostic(
      line,
      `参照先「${token}」は ${expected.join(" / ")} ではありません。`,
      "source-reference-kind-mismatch",
      { reference: token, expected: expected.join(" / ") }
    ));
    return null;
  }
  return { ...resolved, declaration: resolved.segments.at(-1)! };
};

// P6 applyArgs は ScannedArg[] を要求するが DslStatement は DslAttribute[] を運ぶ。
// applyArgs は key/value しか参照しないため、span 側は再構成すれば足りる。
const scannedArgsFromAttrs = (attrs: DslAttribute[]): ScannedArg[] =>
  attrs.map((item) => ({
    key: item.key,
    keySpan: { start: item.keyStart, end: item.keyStart + item.key.length },
    value: item.value,
    valueSpan: { start: item.valueStart, end: item.valueEnd }
  }));

const constructionSpecFor = (statement: DslStatement): DslConstructionSpec | null => {
  if (statement.kind === "group") return constructionFor("group", "");
  if (statement.kind === "element" && statement.type) return constructionFor(statement.category, statement.construction);
  return null;
};

export const applyStatement = (
  element: CadElement,
  statement: DslStatement,
  index: NameIndex,
  diagnostics: DslDiagnostic[],
  elementsForExpressions: CadElement[],
  nameContext: ElementNameContext,
  majorVersion?: DslMajorVersion,
  geometryResolvers?: DslGeometryResolverOverrides,
  statementIndex?: number
): CadElement => {
  const named = {
    ...element,
    name: statement.name,
    ...(statement.modifierNames?.length ? { modifierNames: [...statement.modifierNames] } : { modifierNames: undefined })
  };
  if (statement.kind === "element" && statement.type === "forGroup" && statement.forSource && element.type === "forGroup") {
    const variable = statement.attrs.find((item) => item.key === "variable")?.value ?? (element.type === "forGroup" ? element.variableName : "i");
    return {
      ...(named as Extract<CadElement, { type: "forGroup" }>),
      variableName: unquoteDslString(variable),
      iterationSource: statement.forSource,
      min: 0,
      max: -1,
      step: 1,
      carries: (statement.forCarries ?? []).map((carry) => ({
        name: carry.name,
        typeText: carry.typeText,
        initializer: lowerNumericLiteralMetadata(carry.initializer)
      }))
    };
  }
  const spec = constructionSpecFor(statement);
  if (!spec) return named;

  const result = applyArgs(named, spec, scannedArgsFromAttrs(statement.attrs), {
    index,
    line: statement.line,
    elementsForExpressions,
    nameContext,
    createIntermediateId: createDefaultIntermediateId,
    majorVersion,
    ...geometryResolvers,
    omittedBezierPointSpans: statement.attrs.flatMap(attr => attr.omitStructuredReferenceMarkersInBinding
      ? (attr.structuredReferenceMarkers ?? []).filter(marker => marker.field === "point").map(marker => marker.span)
      : [])
  });
  diagnostics.push(...result.diagnostics.map((item) =>
    item.logicalSpan && statementIndex !== undefined ? { ...item, statementIndex } : item
  ));

  let next = result.element;
  if (statement.kind === "element" && statement.type === "forGroup" && statement.forCarries?.length && next.type === "forGroup") {
    next = {
      ...next,
      carries: statement.forCarries.map((carry) => ({
        name: carry.name,
        typeText: carry.typeText,
        initializer: lowerNumericLiteralMetadata(carry.initializer)
      }))
    };
  }
  if (result.metadata.parent) {
    next = { ...next, parentGroupId: resolveId(result.metadata.parent, index, statement.line, diagnostics, next) };
  }
  if (result.metadata.branch) {
    next = { ...next, conditionalBranch: result.metadata.branch };
  }
  return next;
};

type TransformationStatement = Extract<DslStatement, { kind: "transformation" }>;

const transformationDiagnostic = (
  statement: TransformationStatement,
  message: string,
  code: string,
  logicalSpan?: { start: number; end: number },
  statementIndex?: number,
  parameters?: DiagnosticParameters
): DslDiagnostic => ({
  severity: "error",
  line: statement.line,
  column: 1,
  code,
  message,
  presentation: {
    key: `diagnostic.${code}`,
    ...(parameters ? { parameters } : {})
  },
  ...(logicalSpan && statementIndex !== undefined ? { logicalSpan, statementIndex } : {})
});

const transformationTargetPath = (target: TransformationTargetSelector) =>
  target.stagePath.length ? target.stagePath.join(".") : "<root>";

const targetOccurrenceKey = (target: TransformationTargetSelector) => target.occurrenceIndex ?? "*";

const hasForGroupAncestor = (element: CadElement, elementsById: ReadonlyMap<ElementId, CadElement>) => {
  const visited = new Set<ElementId>();
  let parentId = element.parentGroupId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = elementsById.get(parentId);
    if (!parent) return false;
    if (parent.type === "forGroup") return true;
    parentId = parent.parentGroupId;
  }
  return false;
};

const resolveTransformationOwner = ({
  target,
  statement,
  statementIndex,
  index,
  sourceNamespace,
  sourceElementIds,
  currentElement,
  diagnostics
}: {
  target: DslSourceReference;
  statement: TransformationStatement;
  statementIndex: number;
  index: NameIndex;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  sourceElementIds?: ReadonlyMap<number, ElementId>;
  currentElement?: Pick<CadElement, "parentGroupId">;
  diagnostics: DslDiagnostic[];
}): ElementId | null => {
  if (sourceNamespace && sourceElementIds) {
    const lookup = resolveSourceLexicalPath(sourceNamespace, statementIndex, target.path);
    if (lookup.kind === "resolved" && lookup.declaration.kind === "geometry") {
      const elementId = sourceElementIds.get(lookup.declaration.statementIndex);
      if (elementId) return elementId;
    }
    const message = lookup.kind === "forward"
      ? `transformation target「${target.source}」はこの位置より後で宣言されています。`
      : lookup.kind === "ambiguous"
        ? `transformation target「${target.source}」が曖昧です。`
        : lookup.kind === "resolved"
          ? `transformation target「${target.source}」は geometry ではありません。`
          : `transformation target「${target.source}」を解決できません。`;
    diagnostics.push(transformationDiagnostic(statement, message, "unresolved-transformation-target", target.pathRange, statementIndex, { target: target.source }));
    return null;
  }
  const resolved = resolveElementNamePath({
    path: { absolute: target.path.absolute, parts: target.path.segments },
    elements: index.elements,
    currentElement,
    context: index.nameContext
  });
  if (resolved.status === "resolved") return resolved.element.id;
  diagnostics.push(transformationDiagnostic(
    statement,
    resolved.status === "ambiguous"
      ? `transformation target「${target.source}」が曖昧です。`
      : `transformation target「${target.source}」を解決できません。`,
    "unresolved-transformation-target",
    target.pathRange,
    statementIndex,
    { target: target.source }
  ));
  return null;
};

type ResolvedModuleTransformationOwner = {
  id: ElementId;
  instanceStatementIndex: number;
  /** Exact nested drawable proof; never enter it in the caller's name index. */
  element?: CadElement;
};

const parseTransformationTargetSelector = (
  source: string,
  span: { start: number; end: number },
  statement: TransformationStatement,
  statementIndex: number,
  statements: readonly DslStatement[],
  operation: TransformationStatement["construction"],
  index: NameIndex,
  sourceNamespace: SourceLexicalNamespaceIndex | undefined,
  sourceElementIds: ReadonlyMap<number, ElementId> | undefined,
  resolveModuleOwner: ((target: DslSourceReference, statementIndex: number) => ResolvedModuleTransformationOwner | undefined) | undefined,
  stageDeclarations: ReadonlySet<string>,
  diagnostics: DslDiagnostic[],
  stagedAuthoredEndpoint?: true
): TransformationTargetSelector | null => {
  const authoredTarget = stagedAuthoredEndpoint ? parseDslAuthoredTransformationTarget(source) : null;
  const parsed = authoredTarget ? { kind: "valid" as const, reference: authoredTarget } : parseDslSourceReference(source);
  if (parsed.kind !== "valid") {
    diagnostics.push(transformationDiagnostic(
      statement,
      `transformation target が不正です: ${source}`,
      "malformed-transformation-target",
      { start: span.start + parsed.range.start, end: span.start + parsed.range.end },
      statementIndex,
      { target: source }
    ));
    return null;
  }
  const reference = parsed.reference;
  if (reference.property?.includes("[")) {
    diagnostics.push(transformationDiagnostic(statement, `generated occurrence は stage/property の後ではなく selector の直後に指定してください: ${source}`, "malformed-transformation-target", span, statementIndex, { target: source }));
    return null;
  }
  const propertySegments = reference.property ? reference.property.split(".") : [];
  const endpointKey = operation === "edge" || operation === "extend"
    ? propertySegments.at(-1) === "start" || propertySegments.at(-1) === "end"
      ? propertySegments.at(-1) as "start" | "end"
      : undefined
    : undefined;
  const stagePath = endpointKey ? propertySegments.slice(0, -1) : propertySegments;
  if (stagePath.length > 0) {
    diagnostics.push(transformationDiagnostic(statement, "transformation target は owner または endpoint を指定してください。stage selector は利用できません。", "malformed-transformation-target", span, statementIndex, { target: source }));
  }
  if (stagePath.some((part) => part === "final")) {
    diagnostics.push(transformationDiagnostic(statement, "`final` は transformation target に指定できません。", "invalid-final-transformation-target", span, statementIndex));
  }
  if (operation !== "edge" && operation !== "extend" && (propertySegments.includes("start") || propertySegments.includes("end"))) {
    diagnostics.push(transformationDiagnostic(statement, `${operation} は endpoint ではなく owner / stage を対象にします。`, "transformation-target-kind-incompatible", span, statementIndex, { operation, target: source }));
  }
  if ((operation === "edge" || operation === "extend") && !endpointKey) {
    diagnostics.push(transformationDiagnostic(statement, `${operation} の target には `.concat("`.start` または `.end` が必要です。"), "transformation-target-kind-incompatible", span, statementIndex, { operation, target: source }));
  }
  const moduleOwner = resolveModuleOwner?.(reference, statementIndex);
  const memberSelector = authoredTarget?.postfix?.[0];
  const member = memberSelector?.kind === "member" ? memberSelector : undefined;
  const generated = member && sourceNamespace && !moduleOwner
    ? resolveAuthoredSourceGeometryDeclaration(sourceNamespace, statementIndex, reference.path, member.name)
    : undefined;
  const generatedId = generated ? sourceElementIds?.get(generated.statementIndex) : undefined;
  if (member && !moduleOwner && !generatedId) {
    diagnostics.push(transformationDiagnostic(statement, `transformation target「${source}」を解決できません。`,
      "unresolved-transformation-target",
      { start: span.start + member.nameRange.start, end: span.start + member.nameRange.end },
      statementIndex, { target: source }));
    return null;
  }
  const ownerId = moduleOwner?.id ?? generatedId ?? resolveTransformationOwner({
      target: {
        ...reference,
        pathRange: { start: span.start + reference.pathRange.start, end: span.start + reference.pathRange.end }
      },
      statement,
      statementIndex,
      index,
      sourceNamespace,
      sourceElementIds,
      currentElement: statement.enclosing && sourceElementIds
        ? { parentGroupId: sourceElementIds.get(statement.enclosing.statementIndex) }
        : undefined,
      diagnostics
    });
  if (!ownerId) return null;
  const example = enclosingExampleIndex(statements, statementIndex);
  if (example !== undefined) {
    const ownerStatementIndex = moduleOwner?.instanceStatementIndex ??
      [...(sourceElementIds ?? [])].find(([, id]) => id === ownerId)?.[0];
    if (!exampleAllowsTransformationOwner(statements, example, ownerStatementIndex)) {
      diagnostics.push(transformationDiagnostic(statement, "example から外側の図形を変形できません。", "example-external-transformation-target", span, statementIndex, { target: source }));
      return null;
    }
  }
  const owner = moduleOwner?.element ?? index.elementsById.get(ownerId);
  if (!owner || !isLineLikeElement(owner)) {
    diagnostics.push(transformationDiagnostic(statement, `transformation target「${source}」は線 / path geometry ではありません。`, "transformation-target-kind-incompatible", span, statementIndex, { operation, target: source }));
  }
  const occurrenceIndex = reference.occurrenceIndex ?? undefined;
  if (occurrenceIndex !== undefined && owner && !hasForGroupAncestor(owner, index.elementsById)) {
    diagnostics.push(transformationDiagnostic(statement, `明示された generated occurrence「${source}」は利用できません。`, "generated-occurrence-unavailable", span, statementIndex, { target: source }));
  }
  const canonical = `${formatDslReferencePath(reference.path)}${member ? `.${member.name}` : ""}${occurrenceIndex === undefined ? "" : `[${occurrenceIndex}]`}${reference.property ? `${authoredTarget ? "#" : "."}${reference.property}` : ""}`;
  const stageKey = `${ownerId}\u0000${occurrenceIndex ?? "*"}\u0000${stagePath.join(".")}`;
  const stageDeclared = stageDeclarations.has(stageKey) ||
    (occurrenceIndex !== undefined && stageDeclarations.has(`${ownerId}\u0000*\u0000${stagePath.join(".")}`));
  if (stagePath.length > 0 && stagePath[0] !== "base" && !stageDeclared) {
    const stage = transformationTargetPath({ ownerId, source, canonical, stagePath });
    diagnostics.push(transformationDiagnostic(statement, `stage「${stage}」はこの位置では利用できません。`, "unresolved-transformation-stage", span, statementIndex, { stage, target: source }));
  }
  return {
    source,
    canonical,
    ownerId,
    stagePath,
    ...(occurrenceIndex !== undefined ? { occurrenceIndex } : {}),
    ...(endpointKey ? { endpointKey } : {})
  };
};

const compileTransformationOperation = ({
  statement,
  statementIndex,
  targets,
  elements,
  index,
  diagnostics,
  stageDeclarations,
  sourceNamespace,
  sourceElementIds,
  resolveArgumentAnchor,
  stagedAuthoredEndpoint
}: {
  statement: TransformationStatement;
  statementIndex: number;
  targets: readonly TransformationTargetSelector[];
  elements: CadElement[];
  index: NameIndex;
  diagnostics: DslDiagnostic[];
  stageDeclarations: ReadonlySet<string>;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  sourceElementIds?: ReadonlyMap<number, ElementId>;
  stagedAuthoredEndpoint?: true;
  resolveArgumentAnchor?: (token: string, statementIndex: number) => PointAnchor | undefined;
}): TransformationOperation | null => {
  const mutationSpec = constructionFor("mutation", statement.construction);
  if (!mutationSpec) return null;
  const ignoredTargetArgs = new Set(["end1", "end2", "end", "targets", "target"]);
  const operationSpec: DslConstructionSpec = {
    ...mutationSpec,
    args: mutationSpec.args.filter((argSpec) => !ignoredTargetArgs.has(argSpec.arg))
  };
  const ownerId = targets[0]?.ownerId ?? `transformation:${statementIndex}`;
  const seed = { ...createCadElement(transformationElementType(statement.construction), elements), id: ownerId, name: "",
    parentGroupId: elements.find(element => element.id === ownerId)?.parentGroupId };
  const result = applyArgs(
    seed,
    operationSpec,
    scannedArgsFromAttrs(statement.attrs.filter((item) => item.key !== "enabled")),
    {
      index,
      line: statement.line,
      elementsForExpressions: elements,
      nameContext: index.nameContext,
      createIntermediateId: createDefaultIntermediateId,
      majorVersion: undefined,
      stagedRootScalarReferenceRoles: stagedAuthoredEndpoint,
      normalizeNumeric: (source) => normalizedTransformationNumeric(source, elements, index.nameContext, stageDeclarations, statementIndex, stagedAuthoredEndpoint),
      resolveAnchor: stageAwareAnchorResolver({ stageDeclarations, statementIndex, sourceNamespace, sourceElementIds, resolveArgumentAnchor, stagedAuthoredEndpoint })
    }
  );
  diagnostics.push(...result.diagnostics.map((item) => ({ ...item, statementIndex })));
  switch (statement.construction) {
    case "edge":
      return { kind: "edge", intersectionIndex: (result.element as Extract<CadElement, { type: "edge" }>).intersectionIndex };
    case "extend":
      return { kind: "extend", point: (result.element as Extract<CadElement, { type: "extendTrim" }>).point };
    case "move": {
      const element = result.element as Extract<CadElement, { type: "move" }>;
      return {
        kind: "move",
        startPoint: element.startPoint,
        ...(statement.attrs.some(attr => attr.key === "to") ? { endPoint: element.endPoint } : {}),
        scale: element.scale,
        angleDeg: element.angleDeg,
        mirrorX: element.mirrorX
      };
    }
    case "mirrorMove": {
      const element = result.element as Extract<CadElement, { type: "symmetricMove" }>;
      return { kind: "mirrorMove", axisPoint1: element.axisPoint1, axisPoint2: element.axisPoint2 };
    }
    case "reverse":
      return { kind: "reverse" };
  }
};

const collectTransformationStageDeclarations = ({
  statements,
  candidateStatementIndexes,
  index,
  sourceNamespace,
  sourceElementIds,
  resolveModuleOwner,
  includeStatement,
  stagedAuthoredEndpoint
}: {
  statements: readonly DslStatement[];
  candidateStatementIndexes?: readonly number[];
  index: NameIndex;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  sourceElementIds?: ReadonlyMap<number, ElementId>;
  resolveModuleOwner?: (target: DslSourceReference, statementIndex: number) => ResolvedModuleTransformationOwner | undefined;
  includeStatement: DslStatementInclusion;
  stagedAuthoredEndpoint?: true;
}): Set<string> => {
  const stageDeclarations = new Set<string>();
  const statementIndexes = candidateStatementIndexes ?? statements.map((_, statementIndex) => statementIndex);
  for (const statementIndex of statementIndexes) {
    const candidate = statements[statementIndex];
    if (!candidate) continue;
    if (!includeStatement(candidate, statementIndex) || candidate.kind !== "transformation") continue;
    const targets = candidate.targets.map((target) => parseTransformationTargetSelector(
      target.source,
      target.span,
      candidate,
      statementIndex,
      statements,
      candidate.construction,
      index,
      sourceNamespace,
      sourceElementIds,
      resolveModuleOwner,
      new Set(),
      [],
      stagedAuthoredEndpoint
    ));
    if (enclosingExampleIndex(statements, statementIndex) !== undefined && targets.some((target) => !target)) continue;
    for (const target of targets) {
      if (!target) continue;
      stageDeclarations.add(`${target.ownerId}\u0000${targetOccurrenceKey(target)}\u0000${transformationPrefixName(statementIndex)}`);
    }
  }
  return stageDeclarations;
};

const prefixSelectionFromDeclarations = (
  declarations: ReadonlySet<string>,
  ownerId: ElementId,
  members: readonly string[],
  useStatementIndex: number,
  occurrenceIndex?: string
) => resolveTransformationStageSelection({
  ownerId, members, useStatementIndex, occurrenceIndex, recipes: [],
  stageDeclarations: [...declarations].map((key) => {
    const [ownerId, occurrence, prefix] = key.split("\u0000");
    return { ownerId: ownerId!, stagePath: [prefix!], ...(occurrence !== "*" ? { occurrenceIndex: occurrence } : {}) };
  })
});

const stageAwareAnchorResolver = ({
  stageDeclarations, statementIndex, sourceNamespace, sourceElementIds, resolveArgumentAnchor, stagedAuthoredEndpoint
}: {
  stageDeclarations: ReadonlySet<string>;
  statementIndex: number;
  stagedAuthoredEndpoint?: true;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  sourceElementIds?: ReadonlyMap<number, ElementId>;
  resolveArgumentAnchor?: (token: string, statementIndex: number) => PointAnchor | undefined;
}) => (
  token: string,
  index: NameIndex,
  line: number,
  diagnostics: DslDiagnostic[],
  numeric: (source: string) => NumericValue,
  currentElement?: CadElement,
  sourceSpan?: { start: number; end: number }
) => {
  const resolvedArgument = resolveArgumentAnchor?.(token, statementIndex);
  if (resolvedArgument) return resolvedArgument;
  const authoredOperand = stagedAuthoredEndpoint
    ? parseDslAuthoredConstructionInputReference(token) ?? parseDslAuthoredGeometryOperandReference(token) : null;
  const parsed = authoredOperand ? { kind: "valid" as const, reference: authoredOperand } : parseDslSourceReference(token);
  if (sourceNamespace && parsed.kind === "valid" && parsed.reference.occurrenceIndex === null &&
      authoredOperand?.postfix?.[0]?.kind !== "member") {
    const lookup = resolveSourceLexicalPath(sourceNamespace, statementIndex, parsed.reference.path);
    const declaration = lookup.kind === "resolved" ? lookup.declaration : null;
    const statement = declaration?.statement;
    if (declaration && statement?.kind === "typedDeclaration" && statement.valueType && ["point", "line", "path"].includes(statement.valueType.kind)) {
      const pointKey = parsed.reference.property;
      if ((!pointKey && statement.valueType.kind === "point") || (statement.valueType.kind !== "point" && (pointKey === "start" || pointKey === "end"))) {
        return { mode: "geometryValue" as const, occurrence: { sourceStatementId: declaration.statementId, instancePath: [] }, ...(pointKey ? { pointKey } : {}) };
      }
    }
  }
  // The authored operand belongs to the recipe site, not its target's scope.
  const lexicalIndex: NameIndex = sourceNamespace && sourceElementIds
    ? { ...index, sourceLexicalResolution: {
      ...index.sourceLexicalResolution, sourceNamespace, elementIdByStatementIndex: sourceElementIds,
      statementIndexByElementId: index.sourceLexicalResolution?.statementIndexByElementId ?? new Map(),
      useStatementIndex: statementIndex
    } } : index;
  const anchor = resolveAnchorFromDsl(token, lexicalIndex, line, diagnostics, numeric, currentElement, sourceSpan, authoredOperand);
  if (parsed.kind !== "valid" || (anchor.mode !== "derived" && anchor.mode !== "reference")) return anchor;
  const ownerId = anchor.mode === "derived" ? anchor.elementId : anchor.pointId;
  if (![...stageDeclarations].some(key => key.startsWith(`${ownerId}\u0000`))) return anchor;
  const selection = prefixSelectionFromDeclarations(
    stageDeclarations, anchor.mode === "derived" ? anchor.elementId : anchor.pointId,
    parsed.reference.property?.split(".") ?? [], statementIndex, parsed.reference.occurrenceIndex ?? undefined
  );
  return { ...anchor, ...(anchor.mode === "derived" ? { pointKey: selection.propertyPath.join(".") } : {}), stagePath: selection.stagePath };
};

const compileTransformationRecipes = ({
  statements,
  elements,
  index,
  sourceNamespace,
  sourceElementIds,
  resolveModuleOwner,
  resolveArgumentAnchor,
  stableStatementIdByIndex,
  includeStatement,
  diagnostics,
  stagedAuthoredEndpoint,
  borrowedEdgeTargets
}: {
  statements: readonly DslStatement[];
  elements: CadElement[];
  index: NameIndex;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  sourceElementIds?: ReadonlyMap<number, ElementId>;
  resolveModuleOwner?: (target: DslSourceReference, statementIndex: number) => ResolvedModuleTransformationOwner | undefined;
  stableStatementIdByIndex?: ReadonlyMap<number, string>;
  resolveArgumentAnchor?: (token: string, statementIndex: number) => PointAnchor | undefined;
  includeStatement: DslStatementInclusion;
  diagnostics: DslDiagnostic[];
  stagedAuthoredEndpoint?: true;
  borrowedEdgeTargets?: ReadonlyMap<number, ReadonlySet<number>>;
}): TransformationRecipe[] => {
  const recipes: TransformationRecipe[] = [];
  const stageDeclarations = collectTransformationStageDeclarations({
    statements,
    index,
    sourceNamespace,
    sourceElementIds,
    resolveModuleOwner,
    includeStatement: (candidate, statementIndex) =>
      !borrowedEdgeTargets?.has(statementIndex) && includeStatement(candidate, statementIndex),
    stagedAuthoredEndpoint
  });
  const declaredStageSiblings = new Set<string>();
  const geometryPropertyNames = new Set<string>([
    ...["start", "end", "center", "intermediatePoints"],
    ...["length", "radius", "sweepAngleDeg", "startAngleDeg", "endAngleDeg", "startHandleLength", "endHandleLength", "x", "y"]
  ]);
  // The complete stage namespace is collected before validating any target.
  // Stage lookup is lexical/owner-based, not a source-order availability check.
  for (const [statementIndex, candidate] of statements.entries()) {
    if (!includeStatement(candidate, statementIndex) || candidate.kind !== "transformation") continue;
    const statement = candidate;
    const borrowed = borrowedEdgeTargets?.get(statementIndex);
    const targets = statement.targets.flatMap((target, ordinal) => {
      if (borrowed?.has(ordinal)) {
        diagnostics.push({
          ...transformationDiagnostic(statement,
            `module geometry parameter「${target.source}」はtransformation targetに指定できません。`,
            "module-geometry-parameter-mutation", target.span, statementIndex, { target: target.source }),
          exactSpanOnly: true
        });
        return [];
      }
      const parsed = parseTransformationTargetSelector(
        target.source,
        target.span,
        statement,
        statementIndex,
        statements,
        statement.construction,
        index,
        sourceNamespace,
        sourceElementIds,
        resolveModuleOwner,
        stageDeclarations,
        diagnostics,
        stagedAuthoredEndpoint
      );
      return parsed ? [parsed] : [];
    });
    const expectedCount = statement.construction === "edge" ? 2 : 1;
    // Reject the entire edge, even if dropping a borrowed target leaves two
    // resolvable selectors. Only an ownership-only count cascade is redundant.
    if (borrowed && statement.targets.length === expectedCount && targets.length + borrowed.size === expectedCount) continue;
    if (!borrowed && enclosingExampleIndex(statements, statementIndex) !== undefined && targets.length !== statement.targets.length) continue;
    if (borrowed || (statement.construction === "edge" && targets.length !== expectedCount) ||
        (statement.construction === "extend" && targets.length !== expectedCount) ||
        ((statement.construction === "reverse") && targets.length !== expectedCount) ||
        ((statement.construction === "move" || statement.construction === "mirrorMove") && targets.length < expectedCount)) {
      diagnostics.push(transformationDiagnostic(statement, `${statement.construction} の target 数が不正です。`, "transformation-target-kind-incompatible", undefined, statementIndex, { operation: statement.construction }));
      continue;
    }
    if (statement.stageName && (statement.stageName === "base" || statement.stageName === "final" || statement.stageName === "input")) {
      diagnostics.push(transformationDiagnostic(statement, `stage name「${statement.stageName}」は予約されています。`, "reserved-transformation-stage-name", statement.stageNameSpan ?? undefined, statementIndex, { stage: statement.stageName }));
    }
    if (statement.stageName && (geometryPropertyNames.has(statement.stageName) || isKnownNumericComputedGeometryProperty(statement.stageName))) {
      diagnostics.push(transformationDiagnostic(statement, `stage name「${statement.stageName}」は geometry property と衝突します。`, "transformation-stage-property-collision", statement.stageNameSpan ?? undefined, statementIndex, { stage: statement.stageName }));
    }
    if (!targets.length) continue;
    for (const target of targets) {
      if (!statement.stageName) continue;
      const siblingKey = `${target.ownerId}\u0000${targetOccurrenceKey(target)}\u0000${target.stagePath.join(".")}\u0000${statement.stageName}`;
      if (declaredStageSiblings.has(siblingKey)) {
        diagnostics.push(transformationDiagnostic(statement, `同じ recipe branch に stage「${statement.stageName}」が重複しています。`, "duplicate-transformation-stage", statement.stageNameSpan ?? undefined, statementIndex, { stage: statement.stageName }));
      }
      declaredStageSiblings.add(siblingKey);
      // Keep the sibling key in the same set as a private marker: the full
      // path above is what later target selectors resolve against.
      stageDeclarations.add(siblingKey);
    }
    const operation = compileTransformationOperation({ statement, statementIndex, targets, elements, index, diagnostics, stageDeclarations, sourceNamespace, sourceElementIds, resolveArgumentAnchor, stagedAuthoredEndpoint });
    if (!operation) continue;
    const enabledToken = attr(statement.attrs, "enabled");
    const enabled = enabledToken === undefined ? true : booleanValue(unquoteDslString(enabledToken));
    if (enabled === null) {
      diagnostics.push(transformationDiagnostic(statement, "enabled は true / false で指定してください。", "invalid-transformation-enabled", statement.payloadSpans.enabled, statementIndex));
    }
    // Authored conditions govern recipe execution in every definition root.
    // The same source-to-runtime identity map used for operands identifies
    // controllers, including those nested under pure namespaces.
    const guards: NonNullable<TransformationRecipe["runtimeConditionalGuards"]>[number][] = [];
    let enclosing = statement.enclosing;
    while (enclosing) {
      const controller = statements[enclosing.statementIndex];
      if (!controller || controller.kind === "moduleDefinition" || controller.kind === "example") break;
      const controllerId = sourceElementIds?.get(enclosing.statementIndex);
      if (controllerId && statementTypeOf(controller) === "conditionalGroup") {
        guards.unshift({ controllerId, branch: enclosing.branch });
      }
      enclosing = controller.enclosing;
    }
    recipes.push({
      ...(guards.length ? { runtimeConditionalGuards: guards } : {}),
      id: stableStatementIdByIndex?.get(statementIndex) ?? `transformation:${statementIndex}`,
      sourceStatementIndex: statementIndex,
      ...(stableStatementIdByIndex?.get(statementIndex) ? { sourceStatementId: stableStatementIdByIndex.get(statementIndex) } : {}),
      construction: statement.construction,
      targets,
      recipeOwnerPath: targets[0]?.stagePath ?? [],
      stageName: transformationPrefixName(statementIndex),
      enabled: enabled ?? true,
      operation
    });
  }
  return recipes;
};

type ModuleTransformationCompilation = {
  sourceRecipes: TransformationRecipe[];
  runtimeRecipes: TransformationRecipe[];
};

const transformationRecipeIdentity = (recipe: TransformationRecipe) => recipe.sourceStatementId
  ? `statement:${recipe.sourceStatementId}`
  : `source-index:${recipe.sourceStatementIndex}`;

const transformationArgumentAnchorResolver = (
  runtime: ReturnType<typeof buildModuleGeometryRuntime>,
  sitesFor: (statementIndex: number) => readonly import("./moduleSemanticTypes").ModuleGeometryReferenceSite[],
  instancePath: readonly string[],
  sourceIdByRuntimeId?: ReadonlyMap<ElementId, ElementId>
) => (token: string, statementIndex: number): PointAnchor | undefined => {
  const reference = sitesFor(statementIndex).find(site => site.reference.source.trim() === token.trim())?.reference;
  if (!reference?.target) return undefined;
  // Reuse the canonical source binding and Module runtime lowering for reads.
  const target = runtime.resolveBuiltinTarget(reference.target, instancePath, "point");
  if (!target) return undefined;
  if (target.kind === "geometryValue") return { mode: "geometryValue", occurrence: target.occurrence,
    ...(target.pointKey ? { pointKey: target.pointKey } : {}), ...(target.stagePath ? { stagePath: target.stagePath } : {}) };
  if (target.kind !== "drawable") return undefined;
  const elementId = sourceIdByRuntimeId?.get(target.elementId) ?? target.elementId;
  return target.pointKey
    ? { mode: "derived", elementId, pointKey: target.pointKey, ...(target.stagePath ? { stagePath: target.stagePath } : {}) }
    : { mode: "reference", pointId: elementId, ...(target.stagePath ? { stagePath: target.stagePath } : {}) };
};

const lowerModuleTransformationPointAnchor = (
  anchor: PointAnchor,
  runtimeElementIdBySourceElementId: ReadonlyMap<ElementId, ElementId>,
  runtimeInstancePath: readonly string[]
): PointAnchor => {
  if (anchor.mode === "geometryValue") return { ...anchor, occurrence: { ...anchor.occurrence, instancePath: runtimeInstancePath } };
  if (anchor.mode === "reference") {
    const runtimeElementId = runtimeElementIdBySourceElementId.get(anchor.pointId);
    return runtimeElementId === undefined ? anchor : { ...anchor, pointId: runtimeElementId };
  }
  if (anchor.mode === "derived") {
    const runtimeElementId = runtimeElementIdBySourceElementId.get(anchor.elementId);
    return runtimeElementId === undefined ? anchor : { ...anchor, elementId: runtimeElementId };
  }
  return anchor;
};

const lowerModuleTransformationOperationAnchors = (
  sourceOperation: TransformationOperation,
  runtimeOperation: TransformationOperation,
  runtimeElementIdBySourceElementId: ReadonlyMap<ElementId, ElementId>,
  runtimeInstancePath: readonly string[]
): TransformationOperation => {
  if (sourceOperation.kind !== runtimeOperation.kind) return runtimeOperation;
  switch (runtimeOperation.kind) {
    case "extend":
      if (sourceOperation.kind !== "extend") return runtimeOperation;
      return {
        ...runtimeOperation,
        point: lowerModuleTransformationPointAnchor(sourceOperation.point, runtimeElementIdBySourceElementId, runtimeInstancePath)
      };
    case "move":
      if (sourceOperation.kind !== "move") return runtimeOperation;
      return {
        ...runtimeOperation,
        startPoint: lowerModuleTransformationPointAnchor(sourceOperation.startPoint, runtimeElementIdBySourceElementId, runtimeInstancePath),
        ...(sourceOperation.endPoint === undefined ? {} : {
          endPoint: lowerModuleTransformationPointAnchor(sourceOperation.endPoint, runtimeElementIdBySourceElementId, runtimeInstancePath)
        })
      };
    case "mirrorMove":
      if (sourceOperation.kind !== "mirrorMove") return runtimeOperation;
      return {
        ...runtimeOperation,
        axisPoint1: lowerModuleTransformationPointAnchor(sourceOperation.axisPoint1, runtimeElementIdBySourceElementId, runtimeInstancePath),
        axisPoint2: lowerModuleTransformationPointAnchor(sourceOperation.axisPoint2, runtimeElementIdBySourceElementId, runtimeInstancePath)
      };
    case "edge":
    case "reverse":
      return runtimeOperation;
  }
};

const moduleDefinitionIndexFor = (
  statements: readonly DslStatement[],
  statementIndex: number
): number | null => {
  const visited = new Set<number>();
  let current = statements[statementIndex]?.enclosing?.statementIndex ?? null;
  while (current !== null && !visited.has(current)) {
    visited.add(current);
    const candidate = statements[current];
    if (candidate?.kind === "moduleDefinition") return current;
    current = candidate?.enclosing?.statementIndex ?? null;
  }
  return null;
};

const moduleGeometryStatement = (statement: DslStatement) => {
  if (statement.kind === "group") return true;
  return statement.kind === "element" && statement.type !== null;
};

const sourceScopeForModuleDefinition = ({
  statements,
  definitionStatementIndex,
  bodyStatementIndexes,
  stableStatementIdByIndex
}: {
  statements: readonly DslStatement[];
  definitionStatementIndex: number | null;
  bodyStatementIndexes: readonly number[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
}) => {
  const sourceElementIds = new Map<number, ElementId>();
  for (const statementIndex of bodyStatementIndexes) {
    const statement = statements[statementIndex];
    if (!statement || moduleDefinitionIndexFor(statements, statementIndex) !== definitionStatementIndex) continue;
    if (!moduleGeometryStatement(statement)) continue;
    const identity = stableStatementIdByIndex.get(statementIndex) ?? `module-source:${statementIndex}`;
    sourceElementIds.set(statementIndex, identity);
  }
  const elements = [...sourceElementIds.entries()].flatMap(([statementIndex, id]) => {
    const statement = statements[statementIndex];
    if (!statement) return [];
    const type = statement.kind === "group" ? "group" : statement.kind === "element" ? statement.type : null;
    if (!type) return [];
    const parentStatementIndex = (() => {
      let enclosing = statement.enclosing?.statementIndex;
      while (enclosing !== undefined) {
        if (sourceElementIds.has(enclosing)) return enclosing;
        enclosing = statements[enclosing]?.enclosing?.statementIndex;
      }
      return undefined;
    })();
    return [{
      ...createCadElement(type, [], { createId: () => id }),
      name: statement.name ?? "",
      ...(parentStatementIndex !== undefined ? { parentGroupId: sourceElementIds.get(parentStatementIndex) } : {})
    } as CadElement];
  });
  return { sourceElementIds, elements };
};

/** Collect named Module checkpoints from source declarations before Module
 * recipes are lowered for materialized instances. Target identity and stage
 * path still come from the canonical transformation target parser. */
export const collectTransformationPrefixDeclarationsForSource = ({
  statements,
  stableStatementIdByIndex,
  sourceNamespace,
  stagedAuthoredEndpoint
}: {
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  stagedAuthoredEndpoint?: true;
}): ReadonlyMap<ElementId, readonly TransformationStageDeclaration[]> => {
  const declarationsByOwner = new Map<ElementId, TransformationStageDeclaration[]>();
  const statementIndexesByModuleDefinition = new Map<number, number[]>();
  for (const [statementIndex] of statements.entries()) {
    const definitionStatementIndex = moduleDefinitionIndexFor(statements, statementIndex);
    const indexes = statementIndexesByModuleDefinition.get(definitionStatementIndex ?? -1) ?? [];
    indexes.push(statementIndex);
    statementIndexesByModuleDefinition.set(definitionStatementIndex ?? -1, indexes);
  }
  for (const [definitionKey, bodyStatementIndexes] of statementIndexesByModuleDefinition) {
    const definitionStatementIndex = definitionKey === -1 ? null : definitionKey;
    const transformationStatementIndexes = bodyStatementIndexes.filter((statementIndex) =>
      statements[statementIndex]?.kind === "transformation"
    );
    const scope = sourceScopeForModuleDefinition({
      statements,
      definitionStatementIndex,
      bodyStatementIndexes,
      stableStatementIdByIndex
    });
    const stageKeys = collectTransformationStageDeclarations({
      statements,
      candidateStatementIndexes: transformationStatementIndexes,
      index: createNameIndex(scope.elements),
      sourceNamespace,
      sourceElementIds: scope.sourceElementIds,
      includeStatement: (candidate) => candidate.kind === "transformation",
      stagedAuthoredEndpoint
    });
    for (const key of stageKeys) {
      const [ownerId, occurrenceKey, path] = key.split("\u0000");
      if (!ownerId || !path) continue;
      const declaration: TransformationStageDeclaration = {
        ownerId,
        stagePath: path.split(".").filter(Boolean),
        ...(occurrenceKey && occurrenceKey !== "*" ? { occurrenceIndex: occurrenceKey } : {})
      };
      const declarations = declarationsByOwner.get(ownerId) ?? [];
      declarations.push(declaration);
      declarationsByOwner.set(ownerId, declarations);
    }
  }
  return declarationsByOwner;
};

const sameStatementPath = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((value, index) => value === right[index]);


const sourceElementsForTransformationRecipes = ({
  elements,
  materialization,
  stableStatementIdByIndex,
  rootElementIdsByStatementIndex
}: {
  elements: readonly CadElement[];
  materialization: ModuleMaterialization;
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  rootElementIdsByStatementIndex: ReadonlyMap<number, ElementId>;
}): { elements: CadElement[]; elementIdsByStatementIndex: Map<number, ElementId>; sourceIdByRuntimeId: ReadonlyMap<ElementId, ElementId> } => {
  const sourceElementIdsByStatementIndex = new Map(rootElementIdsByStatementIndex);
  const sourceIdByRuntimeId = new Map<ElementId, ElementId>();
  for (const entry of materialization.executionStatements) {
    if (entry.origin?.kind !== "moduleBody") continue;
    const sourceId = entry.sourceStatementId ?? stableStatementIdByIndex.get(entry.sourceStatementIndex);
    if (!sourceId) continue;
    if (entry.sourceStatementId === stableStatementIdByIndex.get(entry.sourceStatementIndex))
      sourceElementIdsByStatementIndex.set(entry.sourceStatementIndex, sourceId);
    sourceIdByRuntimeId.set(entry.runtimeElementId, sourceId);
  }
  const seen = new Set<ElementId>();
  const sourceElements = elements.flatMap((element) => {
    const sourceId = sourceIdByRuntimeId.get(element.id);
    const id = sourceId ?? element.id;
    if (seen.has(id)) return [];
    seen.add(id);
    return [{
      ...element,
      id,
      ...(element.parentGroupId
        ? { parentGroupId: sourceIdByRuntimeId.get(element.parentGroupId) ?? element.parentGroupId }
        : {})
    }];
  });
  return { elements: sourceElements, elementIdsByStatementIndex: sourceElementIdsByStatementIndex, sourceIdByRuntimeId };
};

const compileModuleTransformationRecipes = ({
  statements,
  materialization,
  elements,
  moduleSemanticAnalysis,
  stableStatementIdByIndex,
  sourceNamespace,
  moduleRuntimeContext,
  moduleGeometryRuntime,
  diagnostics,
  stagedAuthoredEndpoint
}: {
  statements: readonly DslStatement[];
  materialization: import("./moduleMaterialization").ModuleMaterialization;
  elements: CadElement[];
  moduleSemanticAnalysis: NonNullable<CompileDslContext["moduleSemanticAnalysis"]>;
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  moduleRuntimeContext?: CompileDslContext["moduleRuntimeContext"];
  moduleGeometryRuntime: ReturnType<typeof buildModuleGeometryRuntime>;
  diagnostics: DslDiagnostic[];
  stagedAuthoredEndpoint?: true;
}): ModuleTransformationCompilation => {
  const sourceRecipes: TransformationRecipe[] = [];
  const runtimeRecipes: TransformationRecipe[] = [];
  const sourceRecipesByDefinition = new Map<string, Map<string, TransformationRecipe>>();
  const sourceElementIdsByDefinition = new Map<string, ReadonlyMap<number, ElementId>>();
  const borrowedEdgeTargetsByDefinition = new Map<string, ReadonlyMap<number, ReadonlySet<number>>>();
  const rootStatements = statements;
  const rootStatementIds = stableStatementIdByIndex;
  const rootNamespace = sourceNamespace;
  const definitions = moduleRuntimeContext
    ? [...moduleRuntimeContext.documentsById.values()].flatMap(document => document.moduleSemanticAnalysis.definitions)
    : moduleSemanticAnalysis.definitions;
  const definitionKey = (definition: typeof definitions[number]) => `${definition.documentId ?? ""}\u0000${definition.statementId}`;
  const nestedEdgeOwner = (
    caller: typeof definitions[number], target: DslSourceReference, statementIndex: number,
    parent?: ModuleMaterialization["executionStatements"][number]
  ): ResolvedModuleTransformationOwner | undefined => {
    const callerDocument = moduleRuntimeContext?.documentFor(caller.documentId);
    const statements = callerDocument?.statements ?? rootStatements;
    const namespace = callerDocument?.sourceLexicalNamespace ?? rootNamespace;
    const member = target.postfix?.[0];
    const statement = statements[statementIndex];
    if (!stagedAuthoredEndpoint || !namespace || member?.kind !== "member" || target.occurrenceIndex !== null ||
        statement?.kind !== "transformation" || statement.construction !== "edge" || moduleDefinitionIndexFor(statements, statementIndex) !== caller.statementIndex) return undefined;
    const selected = resolveSourceLexicalPath(namespace, statementIndex, target.path, { authoredRolePath: true });
    if (selected.kind !== "resolved" || selected.declaration.kind !== "moduleInstance") return undefined;
    const callerAnalysis = callerDocument?.moduleSemanticAnalysis ?? moduleSemanticAnalysis;
    const child = callerAnalysis.instancesByStatementId.get(selected.declaration.statementId);
    if (!child?.callee || child.callerModuleDefinitionStatementId !== caller.statementId ||
        child.statementIndex !== selected.declaration.statementIndex ||
        (callerDocument && child.documentId !== callerDocument.documentId)) return undefined;
    // A saved callee's identity is authoritative; never substitute a
    // same-index definition from the caller when that identity is absent.
    const callee = moduleRuntimeContext
      ? moduleRuntimeContext.definitionFor(child.callee.definitionIdentity)
      : moduleSemanticAnalysis.definitionsByStatementId.get(child.callee.definitionStatementId);
    if (!callee) return undefined;
    const exported = callee.exports.find(entry => entry.kind === "geometry" && entry.name === member.name);
    if (!exported || exported.kind !== "geometry") return undefined;
    const calleeDocument = moduleRuntimeContext?.documentFor(callee.documentId);
    if (moduleRuntimeContext && (!calleeDocument || exported.exportedIdentity?.documentId !== calleeDocument.documentId)) return undefined;
    const calleeStatements = calleeDocument?.statements ?? rootStatements;
    const calleeIds = calleeDocument?.statementIdByStatementIndex ?? rootStatementIds;
    const body = calleeStatements[exported.exportedStatementIndex];
    if (body?.kind !== "element" || !body.type ||
        moduleDefinitionIndexFor(calleeStatements, exported.exportedStatementIndex) !== callee.statementIndex ||
        calleeIds.get(exported.exportedStatementIndex) !== exported.exportedStatementId) return undefined;
    if (parent) {
      const parentPath = parent.runtimeInstancePath ?? parent.instancePath;
      const childPath = moduleRuntimeContext
        ? moduleRuntimeContext.runtimePathForInstance(parentPath, child) : [...parentPath, child.statementId];
      const exact = materialization.executionStatements.filter(entry =>
        entry.origin?.kind === "moduleBody" &&
        entry.sourceStatementId === exported.exportedStatementId &&
        entry.sourceStatementIndex === exported.exportedStatementIndex &&
        entry.origin.moduleDefinitionStatementId === callee.statementId &&
        (!calleeDocument || entry.origin.sourceDocumentId === calleeDocument.documentId) &&
        sameStatementPath(entry.runtimeInstancePath ?? entry.instancePath, childPath)
      );
      const element = exact.length === 1 ? elements.find(candidate => candidate.id === exact[0]!.runtimeElementId) : undefined;
      if (!element || !isLineLikeElement(element)) return undefined;
      return { id: element.id, instanceStatementIndex: child.statementIndex, element };
    }
    // Definition checking may run with no instance. Give the checked
    // declaration a source-only identity scoped to this child call site.
    const id = encodeIdentityTuple(["module-edge-source", caller.documentId ?? "", caller.statementId,
      child.statementId, callee.documentId ?? "", exported.exportedStatementId]);
    const element = { ...createCadElement(body.type, [], { createId: () => id }), name: body.name ?? "" };
    if (!isLineLikeElement(element)) return undefined;
    return { id, instanceStatementIndex: child.statementIndex, element };
  };
  for (const definition of definitions) {
    const document = moduleRuntimeContext?.documentFor(definition.documentId);
    const statements = document?.statements ?? rootStatements;
    const stableStatementIdByIndex = document?.statementIdByStatementIndex ?? rootStatementIds;
    const sourceNamespace = document?.sourceLexicalNamespace ?? rootNamespace;
    const scope = sourceScopeForModuleDefinition({
      statements,
      definitionStatementIndex: definition.statementIndex,
      bodyStatementIndexes: definition.bodyStatements.map((body) => body.statementIndex),
      stableStatementIdByIndex
    });
    sourceElementIdsByDefinition.set(definitionKey(definition), scope.sourceElementIds);
    const includeDefinitionTransformation = (candidate: DslStatement, statementIndex: number) =>
      candidate.kind === "transformation" && moduleDefinitionIndexFor(statements, statementIndex) === definition.statementIndex;
    const borrowedEdgeTargets = new Map<number, ReadonlySet<number>>();
    const parameterOverlay = {
      bodyScopeId: `module:${definition.statementId}`,
      value: definition,
      parameters: definition.parameters.map((value, index) => ({ index, name: value.name, value }))
    };
    const geometryParameterNames = new Set(
      definition.parameters
        .filter((parameter) => moduleRuntimeGeometryKindOf(parameter.type) !== null)
        .map((parameter) => parameter.name)
    );
    for (const [statementIndex, candidate] of statements.entries()) {
      if (!includeDefinitionTransformation(candidate, statementIndex) || candidate.kind !== "transformation") continue;
      if (stagedAuthoredEndpoint && sourceNamespace && candidate.construction === "edge") {
        const slots = new Set<number>();
        for (const [ordinal, target] of candidate.targets.entries()) {
          const parsed = parseDslAuthoredTransformationTarget(target.source);
          const fallback = parsed ? null : parseDslSourceReference(target.source);
          const reference = parsed ?? (fallback?.kind === "valid" ? fallback.reference : null);
          if (!reference || reference.path.absolute || reference.path.moduleBody || reference.path.segments.length !== 1 ||
              reference.occurrenceIndex !== null) continue;
          const postfix = reference.postfix ?? [];
          const endpoint = postfix[0];
          const bare = !postfix.length && reference.property === null;
          if (!bare && (postfix.length !== 1 || endpoint?.kind !== "geometry" || endpoint.optional ||
              (endpoint.name !== "start" && endpoint.name !== "end"))) continue;
          const owner = resolveModuleLexicalPath({
            sourceNamespace, stableStatementIdByIndex, parameterOverlays: [parameterOverlay]
          }, statementIndex, reference.path);
          if (owner.kind === "parameter" && moduleRuntimeGeometryKindOf(owner.parameter.value.type) !== null) slots.add(ordinal);
        }
        if (slots.size) borrowedEdgeTargets.set(statementIndex, slots);
        continue;
      }
      for (const target of candidate.targets) {
        const authored = stagedAuthoredEndpoint ? parseDslAuthoredTransformationTarget(target.source) : null;
        const parsedTarget = authored ? { kind: "valid" as const, reference: authored } : parseDslSourceReference(target.source);
        const parameterName = parsedTarget.kind === "valid" ? parsedTarget.reference.path.segments[0] : undefined;
        if (parsedTarget.kind !== "valid" || parsedTarget.reference.path.segments.length !== 1 || !parameterName || !geometryParameterNames.has(parameterName)) continue;
        diagnostics.push(transformationDiagnostic(
          candidate,
          `module geometry parameter「${parameterName}」はtransformation targetに指定できません。`,
          "module-geometry-parameter-mutation",
          target.span,
          statementIndex
        ));
      }
    }
    borrowedEdgeTargetsByDefinition.set(definitionKey(definition), borrowedEdgeTargets);
    const definitionSourceRecipes = compileTransformationRecipes({
      stagedAuthoredEndpoint,
      borrowedEdgeTargets,
      statements,
      elements: scope.elements,
      index: createNameIndex(scope.elements),
      resolveModuleOwner: (target, statementIndex) => nestedEdgeOwner(definition, target, statementIndex),
      sourceNamespace,
      sourceElementIds: scope.sourceElementIds,
      // The writable line can live outside the recipe's Group. Use the
      // canonical point operand at the authored site, not the line's scope.
      resolveArgumentAnchor: (token, statementIndex) => {
        if (!stagedAuthoredEndpoint || statements !== rootStatements || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(token)) return undefined;
        const statement = statements[statementIndex];
        if (statement?.kind !== "transformation" || statement.construction !== "extend" ||
            statement.targets.length !== 1 || statement.enclosing?.statementIndex === undefined) return undefined;
        const selector = parseDslAuthoredTransformationTarget(statement.targets[0]!.source);
        if (!selector || (selector.property !== "start" && selector.property !== "end") || selector.occurrenceRange) return undefined;
        const groupIndex = statement.enclosing.statementIndex;
        const group = statements[groupIndex];
        if (group?.kind !== "group" || group.enclosing?.statementIndex !== definition.statementIndex) return undefined;
        const attrs = statement.attrs.filter(item => item.key === "to");
        const attr = attrs[0];
        if (attrs.length !== 1 || attr?.value !== token || attr.physicalSpan?.sourceRevision !== statement.sourceRevision ||
            attr.physicalSpan?.segments.length !== 1) return undefined;
        const bodies = definition.bodyStatements.filter(body => body.statementIndex === statementIndex);
        const body = bodies[0];
        if (bodies.length !== 1 || !body || body.statementId !== stableStatementIdByIndex.get(statementIndex)) return undefined;
        const sites = body.geometryReferences.filter(site => !site.runtimeOnly && site.parameterKey === "point" &&
          site.span.start === attr.valueStart && site.span.end === attr.valueEnd);
        const site = sites[0];
        if (sites.length !== 1 || site?.reference.resolution !== "resolved" || site.reference.source !== token) return undefined;
        const target = site.reference.target;
        if (target?.kind !== "sourceGeometry" || target.category !== "point" || target.geometryKind !== "point" ||
            target.identity?.documentId !== body.identity?.documentId ||
            target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
            target.statementIndex >= statementIndex || scope.sourceElementIds.get(target.statementIndex) !== target.statementId) return undefined;
        const point = statements[target.statementIndex];
        if (point?.kind !== "element" || point.extractPart || point.name !== token ||
            point.enclosing?.statementIndex !== groupIndex) return undefined;
        return { mode: "reference", pointId: target.statementId, stagePath: target.stagePath };
      },
      stableStatementIdByIndex,
      includeStatement: includeDefinitionTransformation,
      diagnostics
    });
    if (statements === rootStatements) sourceRecipes.push(...definitionSourceRecipes);
    sourceRecipesByDefinition.set(definitionKey(definition), new Map(
      definitionSourceRecipes.map((recipe) => [transformationRecipeIdentity(recipe), recipe])
    ));
  }

  for (const instanceEntry of materialization.executionStatements) {
    if (instanceEntry.type !== "moduleInstance" || !instanceEntry.origin) continue;
    const definition = moduleRuntimeContext?.definitionFor(instanceEntry.origin.moduleDefinitionIdentity) ?? definitions.find(candidate =>
      candidate.statementId === instanceEntry.origin?.moduleDefinitionStatementId &&
      candidate.documentId === instanceEntry.origin?.moduleDefinitionDocumentId);
    if (!definition) continue;
    const document = moduleRuntimeContext?.documentFor(definition.documentId);
    const statements = document?.statements ?? rootStatements;
    const stableStatementIdByIndex = document?.statementIdByStatementIndex ?? rootStatementIds;
    const sourceNamespace = document?.sourceLexicalNamespace ?? rootNamespace;
    const bodyEntries = materialization.executionStatements.filter((entry) =>
      entry.origin?.kind === "moduleBody" && sameStatementPath(entry.instancePath, instanceEntry.instancePath)
    );
    const runtimeSourceElementIds = new Map<number, ElementId>(
      bodyEntries.map((entry) => [entry.sourceStatementIndex, entry.runtimeElementId])
    );
    const runtimeElementIds = new Set(bodyEntries.map((entry) => entry.runtimeElementId));
    const runtimeElementIdBySourceElementId = new Map<ElementId, ElementId>();
    const sourceElementIds = sourceElementIdsByDefinition.get(definitionKey(definition));
    for (const entry of bodyEntries) {
      const sourceElementId = sourceElementIds?.get(entry.sourceStatementIndex);
      if (sourceElementId !== undefined) runtimeElementIdBySourceElementId.set(sourceElementId, entry.runtimeElementId);
    }
    const runtimeElements = elements.filter((element) => runtimeElementIds.has(element.id));
    const includeDefinitionTransformation = (candidate: DslStatement, statementIndex: number) =>
      candidate.kind === "transformation" && moduleDefinitionIndexFor(statements, statementIndex) === definition.statementIndex;
    const runtimeDiagnostics: DslDiagnostic[] = [];
    const lowered = compileTransformationRecipes({
      stagedAuthoredEndpoint,
      borrowedEdgeTargets: borrowedEdgeTargetsByDefinition.get(definitionKey(definition)),
      statements,
      elements: runtimeElements,
      index: createNameIndex(runtimeElements),
      resolveModuleOwner: (target, statementIndex) => nestedEdgeOwner(definition, target, statementIndex, instanceEntry),
      sourceNamespace,
      sourceElementIds: runtimeSourceElementIds,
      resolveArgumentAnchor: transformationArgumentAnchorResolver(moduleGeometryRuntime,
        index => definition.bodyStatements.find(body => body.statementIndex === index)?.geometryReferences ?? [],
        instanceEntry.runtimeInstancePath ?? instanceEntry.instancePath),
      stableStatementIdByIndex,
      includeStatement: includeDefinitionTransformation,
      diagnostics: runtimeDiagnostics
    });
    const definitionBodyIndexes = definition.bodyStatements
      .map((body) => body.statementIndex)
      .filter((statementIndex) => moduleDefinitionIndexFor(statements, statementIndex) === definition.statementIndex)
      .sort((left, right) => left - right);
    const bodySpan = Math.max(1, definitionBodyIndexes.length + 1);
    for (const recipe of lowered) {
      const sourceRecipe = sourceRecipesByDefinition.get(definitionKey(definition))?.get(transformationRecipeIdentity(recipe));
      const position = definitionBodyIndexes.indexOf(recipe.sourceStatementIndex);
      runtimeRecipes.push({
        ...recipe,
        id: encodeIdentityTuple(["module-transformation", ...(instanceEntry.runtimeInstancePath ?? instanceEntry.instancePath), recipe.id]),
        runtimeInstancePath: instanceEntry.runtimeInstancePath ?? instanceEntry.instancePath,
        ...(sourceRecipe?.sourceStatementIndex === recipe.sourceStatementIndex
          ? { operation: lowerModuleTransformationOperationAnchors(
              recipe.operation,
              recipe.operation,
              runtimeElementIdBySourceElementId,
              instanceEntry.runtimeInstancePath ?? instanceEntry.instancePath
            ) }
          : {}),
        runtimeSourceOrder: instanceEntry.executionUnitStatementIndex + (Math.max(0, position) + 1) / bodySpan
      });
    }
  }
  return { sourceRecipes, runtimeRecipes };
};

type SourceOutputModel = {
  layouts: Layout[];
  printOutputs: PrintOutput[];
  svgOutputs: SvgOutput[];
  layoutIdsByStatementIndex: Map<number, string>;
  outputIdsByStatementIndex: Map<number, string>;
};

const sourceIdAt = (stableStatementIdByIndex: ReadonlyMap<number, string> | undefined, statementIndex: number) =>
  stableStatementIdByIndex?.get(statementIndex) ?? "";

const isDescendantOf = (element: CadElement, ancestorId: ElementId, elementsById: ReadonlyMap<ElementId, CadElement>) => {
  let current: CadElement | undefined = element;
  while (current?.parentGroupId) {
    if (current.parentGroupId === ancestorId) return true;
    current = elementsById.get(current.parentGroupId);
  }
  return false;
};

const resolvePlacementTarget = ({
  deferInstances,
  token,
  statementIndex,
  sourceNamespace,
  elements,
  elementIdByStatementIndex,
  nameIndex,
  line,
  diagnostics
}: {
  deferInstances: boolean;
  token: string;
  statementIndex: number;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  elements: readonly CadElement[];
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  nameIndex: NameIndex;
  line: number;
  diagnostics: DslDiagnostic[];
}) => {
  if (sourceNamespace) {
    const resolved = sourceDeclarationFor(token, statementIndex, sourceNamespace.namespaceTransition?["group","moduleInstance","geometrySet"]:["group", "moduleInstance"], sourceNamespace, line, diagnostics);
    if (!resolved) return null;
    if(resolved.declaration.kind==="geometrySet"){
      const plan=sourceNamespace.geometrySetPlans?.get(resolved.declaration.statementId);
      if(!plan||plan.status==="invalid"){
        diagnostics.push(diagnostic(line,"place の図形集合を解決できません。","place-geometry-set-unavailable",{reference:token}));
        return null;
      }
      return{declaration:resolved.declaration,group:null,
        geometrySetTarget:{statementId:resolved.declaration.statementId,reference:token}};
    }
    // Lexical preflight precedes materialization of instance containers.
    if (deferInstances && resolved.declaration.kind === "moduleInstance") return null;
    const groupId = elementIdByStatementIndex.get(resolved.declaration.statementIndex);
    const group = groupId ? elements.find((element) => element.id === groupId) : undefined;
    if (!group || group.type !== resolved.declaration.kind) {
      diagnostics.push(diagnostic(
        line,
        `place の参照先はグループではありません: ${token}`,
        "place-target-not-group",
        { reference: token }
      ));
      return null;
    }
    return { declaration: resolved.declaration, group };
  }
  const groupId = resolveId(token, nameIndex, line, diagnostics);
  const group = elements.find((element) => element.id === groupId);
  if (!group || group.type !== "group") {
    diagnostics.push(diagnostic(
      line,
      `place の参照先はグループではありません: ${token}`,
      "place-target-not-group",
      { reference: token }
    ));
    return null;
  }
  return { declaration: null, group };
};

const resolveLayoutOrigin = ({
  moduleGeometryRuntime,
  deferInstances,
  token,
  statementIndex,
  target,
  targetDeclaration,
  sourceNamespace,
  elements,
  elementIdByStatementIndex,
  line,
  diagnostics
}: {
  token: string | undefined;
  statementIndex: number;
  moduleGeometryRuntime?: ReturnType<typeof buildModuleGeometryRuntime>;
  deferInstances: boolean;
  target: CadElement|null;
  targetDeclaration: SourceLexicalDeclaration | null;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  elements: readonly CadElement[];
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  line: number;
  diagnostics: DslDiagnostic[];
}): LayoutOrigin => {
  if (!token) return { kind: "localOrigin" };
  if (!sourceNamespace) {
    diagnostics.push(diagnostic(
      line,
      `place origin は source lexical namespace で解決できません: ${token}`,
      "place-origin-namespace-unavailable",
      { reference: token }
    ));
    return { kind: "localOrigin" };
  }
  const reference = parseDslAuthoredGeometryOperandReference(token);
  const member = reference?.postfix?.[0];
  if (reference && reference.postfix?.length === 1 && member?.kind === "member" && !member.optional) {
    const receiver = resolveSourceLexicalPath(sourceNamespace, statementIndex, reference.path, { authoredRolePath: true });
    if (target?.type === "moduleInstance" || receiver.kind === "resolved" && receiver.declaration.kind === "moduleInstance") {
      // The initial source-only pass has not materialized lexical instances.
      if (deferInstances) return { kind: "localOrigin" };
      const receiverMatchesPlacement = receiver.kind === "resolved" &&
        (target?.type !== "moduleInstance" || receiver.declaration.statementId === targetDeclaration?.statementId);
      const inputOrigin = receiverMatchesPlacement
        ? moduleGeometryRuntime?.resolveRootPointInputExport?.(statementIndex,reference.path,member.name) : null;
      const pointId = receiverMatchesPlacement
        ? inputOrigin?.pointId ?? moduleGeometryRuntime?.resolveRootAuthoredDrawableMember?.(statementIndex, reference.path, member.name)
        : null;
      const point = pointId && elements.find(element => element.id === pointId);
      if (point && isPointElement(point)) {
        if(inputOrigin&&target?.type==="moduleInstance"&&inputOrigin.instanceId!==target.id){
          diagnostics.push(diagnostic(line, `origin の参照先を解決できません: ${token}`,"place-origin-unresolved",{reference:token}));
          return {kind:"localOrigin"};
        }
        if (!target || target.type === "moduleInstance" || isDescendantOf(point, target.id, new Map(elements.map(element => [element.id, element])))) {
          return { kind: "point", pointId: point.id };
        }
        diagnostics.push(diagnostic(
          line, `origin の点は配置対象グループの内部にありません: ${token}`,
          "place-origin-outside-target-group", { reference: token }
        ));
        return { kind: "localOrigin" };
      }
      diagnostics.push(diagnostic(line, `origin の参照先を解決できません: ${token}`,
        "place-origin-unresolved", { reference: token }));
      return { kind: "localOrigin" };
    }
    if(!target){
      const generated=resolveAuthoredSourceGeometryDeclaration(sourceNamespace,statementIndex,reference.path,member.name);
      const pointId=generated?elementIdByStatementIndex.get(generated.statementIndex):undefined;
      const point=pointId?elements.find(element=>element.id===pointId):undefined;
      if(point&&isPointElement(point))return{kind:"point",pointId:point.id};
      diagnostics.push(diagnostic(line,`origin の参照先は点ではありません: ${token}`,"place-origin-not-point",{reference:token}));
      return{kind:"localOrigin"};
    }
  }
  const path = sourceReferencePath(token, line, diagnostics);
  if (!path) return { kind: "localOrigin" };
  const resolved = resolveSourceLexicalPathSegments(sourceNamespace, statementIndex, path);
  if (resolved.lookup.kind !== "resolved") {
    diagnostics.push(diagnostic(
      line,
      `origin の参照先を解決できません: ${token}`,
      "place-origin-unresolved",
      { reference: token }
    ));
    return { kind: "localOrigin" };
  }
  const originDeclaration = resolved.segments.at(-1);
  if (!originDeclaration) return { kind: "localOrigin" };
  if (target && targetDeclaration && originDeclaration.statementId === targetDeclaration.statementId) {
    return { kind: "localOrigin" };
  }
  if (originDeclaration.kind !== "geometry") {
    diagnostics.push(diagnostic(
      line,
      `origin の参照先は点ではありません: ${token}`,
      "place-origin-not-point",
      { reference: token }
    ));
    return { kind: "localOrigin" };
  }
  const pointId = elementIdByStatementIndex.get(originDeclaration.statementIndex);
  const point = pointId ? elements.find((element) => element.id === pointId) : undefined;
  if (!point || !isPointElement(point)) {
    diagnostics.push(diagnostic(
      line,
      `origin の参照先は点ではありません: ${token}`,
      "place-origin-not-point",
      { reference: token }
    ));
    return { kind: "localOrigin" };
  }
  if(!target)return{kind:"point",pointId:point.id};
  if (target.type === "moduleInstance") {
    // The layout's scope only determines how paths are spelled. The point
    // and instance must be declared in the same authored root or Group.
    const scope = sourceNamespace.scopeIndex.scopes.get(originDeclaration.scopeId);
    if (originDeclaration.scopeId !== targetDeclaration?.scopeId ||
        (scope?.kind !== "root" && scope?.kind !== "group" &&
         !(sourceNamespace.namespaceTransition&&scope?.kind==="namespace"))) {
      diagnostics.push(diagnostic(
        line,
        `origin の点は配置対象インスタンスと同じスコープに宣言されていません: ${token}`,
        "place-origin-outside-instance-scope",
        { reference: token }
      ));
      return { kind: "localOrigin" };
    }
    return { kind: "point", pointId: point.id };
  }
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  if (!isDescendantOf(point, target.id, elementsById)) {
    diagnostics.push(diagnostic(
      line,
      `origin の点は配置対象グループの内部にありません: ${token}`,
      "place-origin-outside-target-group",
      { reference: token }
    ));
    return { kind: "localOrigin" };
  }
  return { kind: "point", pointId: point.id };
};

const resolveOutputDeclaration = (
  token: string | undefined,
  statementIndex: number,
  expected: readonly string[],
  sourceNamespace: SourceLexicalNamespaceIndex | undefined,
  line: number,
  diagnostics: DslDiagnostic[]
) => token && sourceNamespace
  ? sourceDeclarationFor(token, statementIndex, expected, sourceNamespace, line, diagnostics)
  : null;

const publicOutputLayerDiagnostics = new WeakSet<DslDiagnostic>();
export const isPublicOutputLayerDiagnostic = (item: DslDiagnostic) => publicOutputLayerDiagnostics.has(item);

const outputLayerReferences = (
  statements: readonly DslStatement[],
  statement: Extract<DslStatement, { kind: "print" | "svg" }>,
  statementIndex: number,
  sourceNamespace: SourceLexicalNamespaceIndex | undefined,
  diagnostics: DslDiagnostic[],
  moduleSemanticAnalysis?: CompileDslContext["moduleSemanticAnalysis"],
  moduleRuntimeContext?: CompileDslContext["moduleRuntimeContext"]
): OutputLayerSelector[] => {
  const attribute = statement.attrs.find((item) => item.key === "layers");
  if (!attribute) {
    diagnostics.push(diagnostic(
      statement.line,
      `${statement.kind} には layers: [layer, ...] が必要です。`,
      "output-layers-required"
    ));
    return [];
  }
  const source = attribute.value;
  const trimmed = source.trim();
  const leading = source.length - source.trimStart().length;
  const sourceOffset = attribute.valueStart + leading;
  const physicalOffsetForValue = (offset: number): number | null => {
    const segments = attribute.physicalSpan?.segments;
    if (!segments?.length) return null;
    let logicalStart = 0;
    for (const segment of segments) {
      const length = segment.to - segment.from;
      const logicalEnd = logicalStart + length;
      if (offset >= logicalStart && offset <= logicalEnd) return segment.from + offset - logicalStart;
      logicalStart = logicalEnd + 1;
    }
    return null;
  };
  const physicalSpanForValueRange = (span: DslSpan): DslSpan | null => {
    const start = physicalOffsetForValue(span.start);
    const end = physicalOffsetForValue(span.end);
    return start !== null && end !== null && end > start ? { start, end } : null;
  };
  const report = (code: string, message: string, span: DslSpan, publicSelector = false) => {
    const item = {
      ...diagnostic(statement.line, message, code),
      logicalSpan: { start: sourceOffset + span.start, end: sourceOffset + span.end },
      statementIndex
    };
    if (publicSelector) publicOutputLayerDiagnostics.add(item);
    diagnostics.push(item);
  };
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
    report("output-layers-list-malformed", "layers は [layer, ...] 形式で指定してください。", { start: 0, end: trimmed.length });
    return [];
  }
  if (trimmed === "[]") {
    report("output-layers-empty", "layers には1つ以上のレイヤーを指定してください。", { start: 0, end: trimmed.length });
    return [];
  }
  const outerScan = scanDslNesting(trimmed);
  const outer = outerScan.matchedDelimiters.find((pair) => pair.open.index === 0 && pair.open.delimiter === "[");
  if (
    !outer || outer.close.index !== trimmed.length - 1 || outerScan.unmatchedOpeners.length ||
    outerScan.unmatchedClosers.length
  ) {
    report("output-layers-list-malformed", "layers の角括弧が正しく対応していません。", { start: 0, end: trimmed.length });
    return [];
  }
  const innerStart = outer.open.index + 1;
  const innerEnd = outer.close.index;
  const innerScan = scanDslNesting(trimmed, { start: innerStart, end: innerEnd });
  if (innerScan.unmatchedOpeners.length || innerScan.unmatchedClosers.length) {
    report("output-layers-list-malformed", "layers の項目に対応していない括弧があります。", { start: innerStart, end: innerEnd });
    return [];
  }
  const ranges: DslSpan[] = [];
  let rangeStart = innerStart;
  for (const comma of innerScan.topLevelCommas) {
    ranges.push({ start: rangeStart, end: comma });
    rangeStart = comma + 1;
  }
  if (rangeStart < innerEnd || ranges.length === 0) ranges.push({ start: rangeStart, end: innerEnd });
  const references: OutputLayerSelector[] = [];
  const allLayerNames = new Set<string>();
  const identities = new Set<string>();
  for (const [itemIndex, range] of ranges.entries()) {
    let start = range.start;
    let end = range.end;
    while (start < end && /\s/.test(trimmed[start]!)) start += 1;
    while (end > start && /\s/.test(trimmed[end - 1]!)) end -= 1;
    if (start === end) {
      // A final whitespace-only fragment after a separator is not a list item.
      const isTrailingComma = itemIndex > 0 && itemIndex === ranges.length - 1 && range.end === innerEnd;
      if (isTrailingComma) continue;
      report("output-layers-entry-empty", "layers に空の項目は指定できません。", range);
      continue;
    }
    const token = trimmed.slice(start, end);
    const tokenSpan = { start, end };
    if (/^all\s/u.test(token)) {
      const name = token.slice(3).trim();
      if (!isAuthoredDslName(name) || name.includes(".")) {
        report("output-layers-entry-malformed", "all の後には修飾していないレイヤー名を1つ指定してください。", tokenSpan);
        continue;
      }
      const sourceSpan = physicalSpanForValueRange(tokenSpan);
      if (!sourceSpan) {
        report("output-layer-reference-span-unavailable", "layers の参照位置をソース上で特定できません。", tokenSpan);
        continue;
      }
      if (allLayerNames.has(name)) {
        report("output-layers-duplicate-reference", "同じレイヤー指定を複数回選択できません。", tokenSpan);
        continue;
      }
      allLayerNames.add(name);
      references.push({ kind: "allByName", name, sourceSpan });
      continue;
    }
    const authored = parseDslAuthoredGeometryOperandReference(token);
    const member = authored?.postfix?.length === 1 && authored.postfix[0]?.kind === "member" &&
      !authored.postfix[0].optional ? authored.postfix[0] : null;
    if (authored && member) {
      const proof = sourceNamespace && moduleSemanticAnalysis
        ? resolveSourcePublicLayer(sourceNamespace, statementIndex, authored.path, member.name, moduleSemanticAnalysis, moduleRuntimeContext)
        : null;
      if (!proof) {
        report(moduleSemanticAnalysis ? "output-layer-reference-undefined" : "output-public-layer-reference-unavailable",
          `公開レイヤー参照を解決できません: ${token}`, tokenSpan, true);
        continue;
      }
      const sourceSpan = physicalSpanForValueRange(tokenSpan);
      if (!sourceSpan) {
        report("output-layer-reference-span-unavailable", "layers の参照位置をソース上で特定できません。", tokenSpan, true);
        continue;
      }
      const { declaration, instance, definition, slot, documentId, instancePath } = proof;
      const identity = sourcePublicLayerSelectionIdentity(instancePath, documentId, declaration.statementId);
      if (identities.has(identity)) {
        report("output-layers-duplicate-reference", "同じレイヤーを複数回選択できません。", tokenSpan, true);
        continue;
      }
      identities.add(identity);
      references.push({
        identity, name: declaration.name, scopeId: declaration.scopeId, reference: token, sourceSpan,
        publicLayer: {
          receiverStatementId: instance.statementId, instancePath, moduleStatementId: definition.statementId,
          slotBlockStatementId: slot.blockStatementId, slotEntryIndex: slot.entryIndex, slotName: slot.name,
          layerStatementId: declaration.statementId,
          ...(documentId === undefined ? {} : { documentId })
        }
      });
      continue;
    }
    // Preserve current source authority during typing a final bare dot, but
    // never return an output selector for that incomplete token.
    if (!moduleSemanticAnalysis && token.endsWith(".")) {
      const incomplete = parseDslSourceReferenceAt(token, 0, token.length, { rolePostfix: true, allowIncompleteProperty: true });
      const suffix = incomplete.kind === "valid" && incomplete.end === token.length &&
        incomplete.reference.postfix?.length === 1 ? incomplete.reference.postfix[0] : null;
      if (suffix?.kind === "member" && !suffix.optional && suffix.name === "") {
        report("output-public-layer-reference-unavailable", "公開レイヤー名が必要です。", tokenSpan, true);
        continue;
      }
    }
    const parsed = parseDslSourceReference(token);
    if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) {
      report("output-layers-entry-malformed", "layers の各項目はレイヤー名または修飾名で指定してください。", tokenSpan);
      continue;
    }
    const path = parsed.reference.path;
    const sourceSpan = physicalSpanForValueRange({ start, end });
    if (!sourceSpan) {
      report("output-layer-reference-span-unavailable", "layers の参照位置をソース上で特定できません。", tokenSpan);
      continue;
    }
    if (!path.absolute && path.segments.length === 1 && path.segments[0] === "default") {
      if (identities.has(DEFAULT_SOURCE_LAYER_ID)) {
        report("output-layers-duplicate-reference", "同じレイヤーを複数回選択できません。", tokenSpan);
        continue;
      }
      identities.add(DEFAULT_SOURCE_LAYER_ID);
      references.push({
        identity: DEFAULT_SOURCE_LAYER_ID,
        name: "default",
        scopeId: "builtin",
        reference: parsed.reference.pathText,
        sourceSpan
      });
      continue;
    }
    if (!sourceNamespace) {
      report("output-layer-reference-unavailable", "layers の参照を解決するソース名前空間がありません。", tokenSpan);
      continue;
    }
    const resolution = resolveSourceOutputLayerPath(sourceNamespace, statements, statementIndex, path);
    if (resolution.lookup.kind !== "resolved") {
      if (resolution.layerFailure === "notLayer") {
        report("output-layer-reference-not-layer", `参照先「${token}」は layer 宣言ではありません。`, tokenSpan);
        continue;
      }
      const inaccessible = resolution.layerFailure === "inaccessible";
      const code = resolution.lookup.kind === "forward"
        ? "output-layer-reference-forward"
        : resolution.lookup.kind === "ambiguous"
          ? "output-layer-reference-ambiguous"
          : resolution.lookup.kind === "invalidTraversal"
            ? "output-layer-reference-invalid-traversal"
            : inaccessible
              ? "output-layer-reference-inaccessible"
              : "output-layer-reference-undefined";
      const message = resolution.lookup.kind === "forward"
        ? `レイヤー参照「${token}」はこの位置より後で宣言されています。`
        : resolution.lookup.kind === "ambiguous"
          ? `レイヤー参照が曖昧です: ${token}`
          : resolution.lookup.kind === "invalidTraversal"
            ? `レイヤー参照「${token}」はこの種類の宣言を辿れません。`
            : inaccessible
              ? `レイヤー参照「${token}」はこの lexical scope から参照できません。`
              : `未定義のレイヤー参照です: ${token}`;
      report(code, message, tokenSpan);
      continue;
    }
    const declaration = resolution.segments.at(-1);
    if (!declaration || declaration.kind !== "layer") {
      report("output-layer-reference-not-layer", `参照先「${token}」は layer 宣言ではありません。`, tokenSpan);
      continue;
    }
    if (identities.has(declaration.statementId)) {
      report("output-layers-duplicate-reference", "同じレイヤーを複数回選択できません。", tokenSpan);
      continue;
    }
    identities.add(declaration.statementId);
    references.push({
      identity: declaration.statementId,
      name: declaration.name,
      scopeId: declaration.scopeId,
      reference: parsed.reference.pathText,
      sourceSpan
    });
  }
  return references;
};

export const buildSourceOutputModel = ({
  moduleGeometryRuntime,
  statements,
  elements,
  nameIndex,
  sourceNamespace,
  elementIdByStatementIndex,
  stableStatementIdByIndex,
  diagnostics,
  includeStatement,
  moduleSemanticAnalysis,
  moduleRuntimeContext
}: {
  statements: DslStatement[];
  elements: CadElement[];
  nameIndex: NameIndex;
  moduleGeometryRuntime?: ReturnType<typeof buildModuleGeometryRuntime>;
  moduleSemanticAnalysis?: CompileDslContext["moduleSemanticAnalysis"];
  moduleRuntimeContext?: CompileDslContext["moduleRuntimeContext"];
  sourceNamespace?: SourceLexicalNamespaceIndex;
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  stableStatementIdByIndex?: ReadonlyMap<number, string>;
  diagnostics: DslDiagnostic[];
  includeStatement: DslStatementInclusion;
}): SourceOutputModel => {
  const layouts: Layout[] = [];
  const printOutputs: PrintOutput[] = [];
  const svgOutputs: SvgOutput[] = [];
  const layoutIdsByStatementIndex = new Map<number, string>();
  const outputIdsByStatementIndex = new Map<number, string>();
  const nameContext = nameIndex.nameContext;
  const validateNumericOptions = (statement: DslStatement, statementIndex: number, keys: readonly string[]) => {
    for (const attribute of statement.attrs) {
      if (!keys.includes(attribute.key)) continue;
      if (authoredNumericLiteralParts(attribute.value.trim())) continue;
      const { error } = numericLiteralSourceProjection(attribute.value);
      if (error?.code !== "invalid-number-literal-options") continue;
      diagnostics.push({
        ...diagnostic(statement.line, error.message, error.code),
        statementIndex,
        logicalSpan: { start: attribute.valueStart + error.span.start, end: attribute.valueStart + error.span.end }
      });
    }
  };

  for (const [statementIndex, statement] of statements.entries()) {
    if (!includeStatement(statement, statementIndex) || statement.kind !== "layout" || !statement.name) continue;
    const layoutId = sourceIdAt(stableStatementIdByIndex, statementIndex);
    validateNumericOptions(statement, statementIndex, ["scale"]);
    const scaleSource = attr(statement.attrs, "scale");
    const scale = normalizedNumeric(scaleSource ?? "1", elements, nameContext);
    const scaleLiteral = numericLiteral(scaleSource ?? "1");
    if (scaleLiteral !== null && (!scaleLiteral.finite || scaleLiteral.value <= 0)) {
      diagnostics.push(diagnostic(
        statement.line,
        "layout scale は有限の正の値で指定してください。",
        "invalid-layout-scale"
      ));
    }
    const placements: LayoutPlacement[] = [];
    for (const [memberIndex, member] of statements.entries()) {
      if (!includeStatement(member, memberIndex) || member.kind !== "place" || member.enclosing?.statementIndex !== statementIndex) continue;
      const target = resolvePlacementTarget({
        deferInstances: !moduleSemanticAnalysis,
        token: member.group,
        statementIndex: memberIndex,
        sourceNamespace,
        elements,
        elementIdByStatementIndex,
        nameIndex,
        line: member.line,
        diagnostics
      });
      validateNumericOptions(member, memberIndex, ["at", "scale", "angle"]);
      const atSource = attr(member.attrs, "at");
      const at = atSource ? coordinatePair(atSource) : null;
      if (!at) {
        diagnostics.push(diagnostic(
          member.line,
          "place には `at: (x, y)` が必要です。",
          "place-position-required"
        ));
      }
      const atX = normalizedNumeric(at?.x ?? "0", elements, nameContext);
      const atY = normalizedNumeric(at?.y ?? "0", elements, nameContext);
      const scaleSource = attr(member.attrs, "scale");
      const angleSource = attr(member.attrs, "angle") ?? "0";
      const angleValue = normalizedNumeric(angleSource, elements, nameContext);
      const angleLiteral = numericLiteral(angleSource);
      const normalizedAngle = angleLiteral === null || !angleLiteral.finite
        ? angleValue
        : ((angleLiteral.value % 360) + 360) % 360;
      const mirrorToken = attr(member.attrs, placeMirrorAttrKey) ?? "false";
      const mirrorValue = normalizePlaceMirrorValue(mirrorToken);
      if (mirrorValue === null) diagnostics.push(diagnostic(
        member.line,
        `place mirror は ${placeMirrorValues.join(" / ")} で指定してください。`,
        "invalid-place-mirror"
      ));
      const scaleLiteral = scaleSource === undefined ? null : numericLiteral(scaleSource);
      if (scaleLiteral !== null && (!scaleLiteral.finite || scaleLiteral.value <= 0)) {
        diagnostics.push(diagnostic(
          member.line,
          "place scale は有限の正の値で指定してください。",
          "invalid-place-scale"
        ));
      }
      if (angleLiteral !== null && !angleLiteral.finite) {
        diagnostics.push(diagnostic(
          member.line,
          "place angle は有限の値で指定してください。",
          "invalid-place-angle"
        ));
      }
      if (!target) continue;
      const placementId = sourceIdAt(stableStatementIdByIndex, memberIndex);
      const originAttribute = member.attrs.find(attribute => attribute.key === "origin");
      const originDiagnostics: DslDiagnostic[] = [];
      const origin = resolveLayoutOrigin({
        moduleGeometryRuntime,
        deferInstances: !moduleSemanticAnalysis,
        token: originAttribute?.value,
        statementIndex: memberIndex,
        target: target.group,
        targetDeclaration: target.declaration,
        sourceNamespace,
        elements,
        elementIdByStatementIndex,
        line: member.line,
        diagnostics: originDiagnostics
      });
      // All failures emitted by this resolution concern the authored origin
      // operand. Carry its parser-owned span to the common compiler projector.
      for (const issue of originDiagnostics) diagnostics.push(originAttribute ? {
        ...issue, logicalSpan: { start: originAttribute.valueStart, end: originAttribute.valueEnd },
        statementIndex: memberIndex
      } : issue);
      placements.push({
        id: placementId,
        ...(target.geometrySetTarget?{geometrySetTarget:target.geometrySetTarget}:{groupId:target.group!.id}),
        origin,
        at: { x: atX, y: atY },
        ...(scaleSource !== undefined ? { scale: normalizedNumeric(scaleSource, elements, nameContext) } : {}),
        angleDeg: normalizedAngle,
        mirror: mirrorValue ?? false
      });
    }
    layouts.push({ id: layoutId, name: statement.name, scale, placements });
    layoutIdsByStatementIndex.set(statementIndex, layoutId);
  }

  const layoutById = new Map(layouts.map((layout) => [layout.id, layout]));
  for (const [statementIndex, statement] of statements.entries()) {
    if (!includeStatement(statement, statementIndex) || (statement.kind !== "print" && statement.kind !== "svg")) continue;
    validateNumericOptions(statement, statementIndex, statement.kind === "print" ? ["overlap"] : ["margin"]);
    const outputId = sourceIdAt(stableStatementIdByIndex, statementIndex);
    const layoutReference = resolveOutputDeclaration(attr(statement.attrs, "layout"), statementIndex, ["layout"], sourceNamespace, statement.line, diagnostics);
    const layoutId = layoutReference?.declaration.statementId ?? "";
    if (layoutId && !layoutById.has(layoutId)) diagnostics.push(diagnostic(
      statement.line,
      "print/svg layout の宣言を取得できません。",
      "output-layout-unavailable"
    ));
    const layers = outputLayerReferences(
      statements, statement, statementIndex, sourceNamespace, diagnostics, moduleSemanticAnalysis, moduleRuntimeContext
    );
    if (statement.kind === "print") {
      const paperSource = attr(statement.attrs, "paper") ?? "a4";
      const paper = printPaperOptions.find(option => option.id === paperSource);
      if (!paper) diagnostics.push(diagnostic(
        statement.line,
        `print paper は ${printPaperValues.join(" または ")} で指定してください。`,
        "invalid-print-paper"
      ));
      const orientationSource = attr(statement.attrs, "orientation") ?? "portrait";
      const orientation = printOrientationValues.find(option => option === orientationSource);
      if (!orientation) diagnostics.push(diagnostic(
        statement.line,
        `orientation は ${printOrientationValues.join(" / ")} で指定してください。`,
        "invalid-print-orientation"
      ));
      const overlapAttribute = statement.attrs.find((item) => item.key === "overlap");
      const overlapSource = overlapAttribute?.value ?? "0";
      const overlapLiteral = numericLiteral(overlapSource);
      if (overlapLiteral !== null && overlapLiteral.value < 0) diagnostics.push(diagnostic(
        statement.line,
        "print overlap は 0 以上で指定してください。",
        "invalid-print-overlap"
      ));
      if (overlapLiteral !== null && overlapLiteral.finite && paper) {
        const width = orientation === "landscape" ? paper.heightMm : paper.widthMm;
        const height = orientation === "landscape" ? paper.widthMm : paper.heightMm;
        if (width - overlapLiteral.value * 2 <= 0 || height - overlapLiteral.value * 2 <= 0) {
          const overlapUpperBound = Math.min(width, height) / 2;
          const paperLabel = paper.id.toUpperCase();
          const orientationLabel = orientation ?? "portrait";
          diagnostics.push({
            ...diagnostic(
              statement.line,
              `print の overlap が大きすぎます。${paperLabel} ${orientationLabel} では overlap を ${overlapUpperBound}mm 未満にしてください。`,
              "print-overlap-too-large",
              { paper: paperLabel, orientation: orientationLabel, maximum: overlapUpperBound }
            ),
            ...(overlapAttribute ? {
              logicalSpan: { start: overlapAttribute.valueStart, end: overlapAttribute.valueEnd },
              statementIndex
            } : {})
          });
        }
      }
      printOutputs.push({
        id: outputId,
        name: statement.name,
        layoutId,
        layers,
        paper: paper?.id ?? "a4",
        orientation: orientation ?? "portrait",
        overlap: normalizedNumeric(overlapSource, elements, nameContext)
      });
    } else {
      const marginSource = attr(statement.attrs, "margin") ?? "0";
      const marginLiteral = numericLiteral(marginSource);
      if (marginLiteral !== null && marginLiteral.value < 0) diagnostics.push(diagnostic(
        statement.line,
        "svg margin は 0 以上で指定してください。",
        "invalid-svg-margin"
      ));
      svgOutputs.push({
        id: outputId,
        name: statement.name,
        layoutId,
        layers,
        margin: normalizedNumeric(marginSource, elements, nameContext)
      });
    }
    outputIdsByStatementIndex.set(statementIndex, outputId);
  }
  return { layouts, printOutputs, svgOutputs, layoutIdsByStatementIndex, outputIdsByStatementIndex };
};

export const compileDslToElements = (source: string, context: CompileDslContext): CompileDslResult => {
  const parsed = context.preparsed ?? (context.stagedRootScalarReferenceRoles
    ? parseDslSnapshot({ normalizedSource: source.replace(/\r\n/g, "\n"), sourceRevision: 0 }, true)
    : parseDsl(source));
  const diagnostics: DslDiagnostic[] = [...parsed.diagnostics];
  const independentDiagnostics = (context as IndependentDiagnosticContext)[independentCompilerDiagnostics];
  const buildTrackedSourceOutputModel: typeof buildSourceOutputModel = independentDiagnostics
    ? inputs => {
      const firstOutputDiagnostic = inputs.diagnostics.length;
      const output = buildSourceOutputModel(inputs);
      for (let i = firstOutputDiagnostic; i < inputs.diagnostics.length; i++) {
        independentDiagnostics.add(inputs.diagnostics[i]!);
      }
      return output;
    }
    : buildSourceOutputModel;
  const sourceNamespace = context.sourceLexicalResolution?.sourceNamespace;
  const rootDocumentId = context.moduleRuntimeContext?.rootDocumentId ?? context.sourceLexicalResolution?.documentId;
  const dependentStyles: DependentStylePaint[] = [];
  const modifiers = modifierDefinitionsFromStatements(parsed.statements, sourceNamespace, diagnostics, rootDocumentId,
    context.moduleSemanticAnalysis, context.moduleRuntimeContext, context.stableStatementIdByIndex, dependentStyles);
  // Same missing-attribute-value carve-out as dslDocument.ts's fatal gates:
  // an intentionally-blank `key:` value must not prevent every other
  // statement in the document from compiling into elements.
  // Keep exact-current owner/stage metadata queryable while a transformation
  // header is unfinished. Diagnostics remain errors and the document facade
  // still fails closed; no invalid target becomes an evaluation dependency.
  if (parsed.diagnostics.some((item) => item.severity === "error" &&
    item.code !== MISSING_ATTRIBUTE_VALUE_CODE &&
    // Keep the enclosing Group/instance authority for completion while the
    // public member is empty. The document facade still rejects the error.
    item.code !== "layer-visibility-public-target-incomplete" &&
    !isTransformationAuthoringDiagnostic(item, parsed.statements)
  )) {
    return {
      elements: context.elements,
      transformationRecipes: [],
      modifiers,
      selectedElementId: null,
      selectedElementIds: [],
      layouts: context.layouts,
      printOutputs: context.printOutputs,
      svgOutputs: context.svgOutputs,
      diagnostics,
      changedCount: 0
    };
  }

  const includeStatement: DslStatementInclusion = (_statement, statementIndex) =>
    isCompilableDslStatement(parsed.statements, statementIndex);
  const documentMode = context.mode === "document";
  if (!documentMode) {
    const modifierNames = new Set(modifiers.map((modifier) => modifier.name));
    const modifierStatements = parsed.statements.filter((statement, statementIndex) => isCompilableDslStatement(parsed.statements, statementIndex));
    for (const statement of modifierStatements) {
      if (!isElementDslStatement(statement)) continue;
      for (const modifierName of statement.modifierNames ?? []) {
        if (!modifierNames.has(modifierName)) {
          const unresolvedStyle = diagnostic(
            statement.line,
            `未定義の style です: ${modifierName}`,
            "undefined-drawing-style",
            { name: modifierName }
          );
          diagnostics.push(unresolvedStyle);
          independentDiagnostics?.add(unresolvedStyle);
        }
      }
    }
  }
  if (sourceNamespace) {
    const referenced = new Set([...sourceNamespace.styleSelectorsByStatementIndex.values()].flatMap(selectors =>
      selectors.flatMap(selector => selector.declaration ? [selector.declaration.statementId] : [])
    ));
    for(const plan of sourceNamespace.geometrySetApplyPlans?.values()??[])
      for(const operand of plan.operands)if(operand.role==="style")referenced.add(operand.declarationStatementId);
    for (const declaration of sourceNamespace.styleDeclarations) {
      if (referenced.has(declaration.statementId) || !declaration.nameSpan) continue;
      diagnostics.push({
        severity: "warning", line: declaration.statement.line, column: declaration.nameSpan.start + 1,
        code: "unused-drawing-style", message: `Style「${declaration.name}」はどこからも使用されていません。`,
        presentation: { key: "diagnostic.unused-drawing-style", parameters: { name: declaration.name } },
        logicalSpan: declaration.nameSpan, statementIndex: declaration.statementIndex
      });
    }
  }
  if (documentMode && context.moduleSemanticAnalysis && context.stableStatementIdByIndex) {
    const moduleMaterialization = materializeModuleExecution({
      statements: parsed.statements,
      stableStatementIdByIndex: context.stableStatementIdByIndex,
      assignedElementIds: context.assignedElementIds ?? new Map(),
      moduleSemanticAnalysis: context.moduleSemanticAnalysis,
      moduleRuntimeContext: context.moduleRuntimeContext
    });
    const moduleGeometryRuntime = buildModuleGeometryRuntime({
      statements: parsed.statements,
      stableStatementIdByIndex: context.stableStatementIdByIndex,
      moduleSemanticAnalysis: context.moduleSemanticAnalysis,
      moduleMaterialization,
      moduleRuntimeContext: context.moduleRuntimeContext,
      sourceNamespace: context.sourceLexicalResolution?.sourceNamespace
    });
    diagnostics.push(...moduleGeometryRuntime.diagnostics);
    const materializedDocuments = new Set(moduleMaterialization.executionStatements.flatMap(({ origin }) => {
      if (!origin) return [];
      // A concrete call owns validation even if its saved callee has only
      // inert declarations, so no execution element names that callee as source.
      return [origin.sourceDocumentId, origin.moduleDefinitionDocumentId]
        .filter((id): id is DocumentId => id !== undefined && id !== rootDocumentId);
    }));
    for (const documentId of materializedDocuments) {
      const owner = context.moduleRuntimeContext?.documentFor(documentId);
      if (owner) modifiers.push(...modifierDefinitionsFromStatements(owner.statements, owner.sourceLexicalNamespace, diagnostics, documentId,
        owner.moduleSemanticAnalysis, context.moduleRuntimeContext, owner.statementIdByStatementIndex, dependentStyles));
    }
    const paintProjection = sourceNamespace && dependentStyles.length ? projectModuleStylePaints(
      moduleMaterialization.executionStatements, dependentStyles, { statements: parsed.statements,
        ids: context.stableStatementIdByIndex, namespace: sourceNamespace, analysis: context.moduleSemanticAnalysis },
      context.moduleRuntimeContext, diagnostics
    ) : undefined;
    if (paintProjection) modifiers.push(...paintProjection.modifiers);
    const materialized = compileMaterializedExecution({
      resolveStyleIdsForEntry: paintProjection?.resolveStyleIdsForEntry,
      statements: parsed.statements,
      context,
      diagnostics,
      materialization: moduleMaterialization,
      moduleGeometryRuntime,
      applyStatement,
      buildSourceOutputModel: buildTrackedSourceOutputModel
    });
    // Root recipes target the materialized root geometry. Module-body recipes
    // use the same transformation compiler against each module definition and
    // concrete instance scope; they remain recipe values rather than drawable
    // elements.
    const sourceTransformationElements = sourceElementsForTransformationRecipes({
      elements: materialized.elements,
      materialization: moduleMaterialization,
      stableStatementIdByIndex: context.stableStatementIdByIndex,
      rootElementIdsByStatementIndex: moduleMaterialization.elementIdBySourceStatementIndex
    });
    const rootTransformationRecipes = compileTransformationRecipes({
      stagedAuthoredEndpoint: context.stagedRootScalarReferenceRoles,
      statements: parsed.statements,
      elements: sourceTransformationElements.elements,
      resolveArgumentAnchor: transformationArgumentAnchorResolver(moduleGeometryRuntime,
        index => context.moduleSemanticAnalysis!.rootGeometryReferencesByStatementId.get(context.stableStatementIdByIndex!.get(index)!) ?? [],
        [], sourceTransformationElements.sourceIdByRuntimeId),
      index: createNameIndex(sourceTransformationElements.elements),
      sourceNamespace: context.sourceLexicalResolution?.sourceNamespace,
      sourceElementIds: sourceTransformationElements.elementIdsByStatementIndex,
      stableStatementIdByIndex: context.stableStatementIdByIndex,
      resolveModuleOwner: (target, statementIndex) => moduleQualifiedOwnerFor({
        target,
        statementIndex,
        sourceNamespace: context.sourceLexicalResolution?.sourceNamespace,
        moduleSemanticAnalysis: context.moduleSemanticAnalysis!,
        materialization: moduleMaterialization,
        moduleRuntimeContext: context.moduleRuntimeContext,
        runtime: false
      }),
      includeStatement: (statement, statementIndex) =>
        includeStatement(statement, statementIndex) && !isInUnloweredModuleSubtree(parsed.statements, statementIndex),
      diagnostics
    });
    const runtimeRootDiagnostics: DslDiagnostic[] = [];
    const runtimeRootTransformationRecipes = compileTransformationRecipes({
      stagedAuthoredEndpoint: context.stagedRootScalarReferenceRoles,
      statements: parsed.statements,
      elements: materialized.elements,
      resolveArgumentAnchor: transformationArgumentAnchorResolver(moduleGeometryRuntime,
        index => context.moduleSemanticAnalysis!.rootGeometryReferencesByStatementId.get(context.stableStatementIdByIndex!.get(index)!) ?? [], []),
      index: createNameIndex(materialized.elements, context.sourceLexicalResolution),
      sourceNamespace: context.sourceLexicalResolution?.sourceNamespace,
      sourceElementIds: moduleMaterialization.elementIdBySourceStatementIndex,
      stableStatementIdByIndex: context.stableStatementIdByIndex,
      resolveModuleOwner: (target, statementIndex) => moduleQualifiedOwnerFor({
        target,
        statementIndex,
        sourceNamespace: context.sourceLexicalResolution?.sourceNamespace,
        moduleSemanticAnalysis: context.moduleSemanticAnalysis!,
        materialization: moduleMaterialization,
        moduleRuntimeContext: context.moduleRuntimeContext,
        runtime: true
      }),
      includeStatement: (statement, statementIndex) =>
        includeStatement(statement, statementIndex) && !isInUnloweredModuleSubtree(parsed.statements, statementIndex),
      diagnostics: runtimeRootDiagnostics
    });
    diagnostics.push(...runtimeRootDiagnostics);
    const moduleTransformationCompilation = compileModuleTransformationRecipes({
      stagedAuthoredEndpoint: context.stagedRootScalarReferenceRoles,
      statements: parsed.statements,
      materialization: moduleMaterialization,
      moduleGeometryRuntime,
      elements: materialized.elements,
      moduleSemanticAnalysis: context.moduleSemanticAnalysis,
      stableStatementIdByIndex: context.stableStatementIdByIndex,
      sourceNamespace: context.sourceLexicalResolution?.sourceNamespace,
      moduleRuntimeContext: context.moduleRuntimeContext,
      diagnostics
    });
    const transformationRecipes = [
      ...rootTransformationRecipes,
      ...moduleTransformationCompilation.sourceRecipes
    ];
    const orderedRuntimeRecipes = [
      ...runtimeRootTransformationRecipes,
      ...moduleTransformationCompilation.runtimeRecipes
    ].sort((left, right) =>
      (left.runtimeSourceOrder ?? left.sourceStatementIndex) -
      (right.runtimeSourceOrder ?? right.sourceStatementIndex)
    );
    // Fractions describe positions within a definition, not between a caller
    // and its child. A coupled caller edge consumes the child's completed
    // root branch. Pull only that exact descendant owner's chain before it,
    // preserving the chain's order and leaving unrelated recipes alone.
    const runtimeTransformationRecipes: TransformationRecipe[] = [];
    const emitted = new Set<TransformationRecipe>();
    const emitRuntimeRecipe = (recipe: TransformationRecipe) => {
      if (emitted.has(recipe)) return;
      const caller = recipe.runtimeInstancePath;
      if (recipe.construction === "edge" && caller) {
        const ownerIds = new Set(recipe.targets.filter(target => target.stagePath.length === 0).map(target => target.ownerId));
        for (const child of orderedRuntimeRecipes) {
          const path = child.runtimeInstancePath;
          if (path?.length === caller.length + 1 && sameStatementPath(path.slice(0, -1), caller) &&
              child.targets.some(target => target.stagePath.length === 0 && ownerIds.has(target.ownerId))) {
            emitRuntimeRecipe(child);
          }
        }
      }
      emitted.add(recipe);
      runtimeTransformationRecipes.push(recipe);
    };
    for (const recipe of orderedRuntimeRecipes) emitRuntimeRecipe(recipe);
    const {finalizeDirectModuleLineReadStages,...finalizedModuleGeometryRuntime}=moduleGeometryRuntime;
    diagnostics.push(...(finalizeDirectModuleLineReadStages?.(runtimeTransformationRecipes)??[]));
    return {
      ...materialized,
      moduleGeometryRuntime:finalizedModuleGeometryRuntime,
      transformationRecipes,
      documentTransformationRecipes: rootTransformationRecipes,
      runtimeTransformationRecipes,
      modifiers,
    };
  }
  const existing = documentMode ? [] : context.elements;
  const statementIndexOf = new Map<DslStatement, number>(
    parsed.statements.map((statement, index) => [statement, index])
  );
  const elementStatements = parsed.statements.filter(
    (statement, statementIndex) => isElementDslStatement(statement) && isCompilableDslStatement(parsed.statements, statementIndex)
  );
  const statementsWithIds = elementStatements.map((statement) => {
    const type = statementTypeOf(statement);
    return {
      statement,
      type,
      id:
        attr(statement.attrs, "id") ??
        context.assignedElementIds?.get(statementIndexOf.get(statement) ?? -1) ??
        (statement.name
          ? existing.find((element) => element.name === statement.name && element.type === type)?.id
          : undefined)
    };
  });
  const createdIds = new Map<DslStatement, ElementId>();
  for (const item of statementsWithIds) {
    createdIds.set(item.statement, item.id ?? createCadElement(item.type, existing).id);
  }

  const blockContextOf = (
    statement: DslStatement
  ): { parentId: ElementId; branch?: "then" | "else" } | null => {
    if (!statement.enclosing) return null;
    let enclosing: DslStatement["enclosing"] = statement.enclosing;
    while (enclosing && ["extract", "namespace"].includes(parsed.statements[enclosing.statementIndex]?.kind)) enclosing = parsed.statements[enclosing.statementIndex].enclosing;
    if (!enclosing) return null;
    const parentStatement = parsed.statements[enclosing.statementIndex];
    if (!parentStatement || !isElementDslStatement(parentStatement)) return null;
    const parentId = createdIds.get(parentStatement);
    if (!parentId) return null;
    return {
      parentId,
      ...(statementTypeOf(parentStatement) === "conditionalGroup"
        ? { branch: enclosing.branch }
        : {})
    };
  };

  const withBlockContext = (element: CadElement, statement: DslStatement): CadElement => {
    const block = blockContextOf(statement);
    if (!block) return element;
    return {
      ...element,
      parentGroupId: block.parentId,
      ...(block.branch ? { conditionalBranch: block.branch } : {})
    };
  };

  let placeholderElements = statementsWithIds.map(({ statement, type }) => ({
    ...createCadElement(type, existing, { createId: () => createdIds.get(statement) ?? "" }),
    name: statement.name
  }));
  const preliminaryIndex = createNameIndex([...existing, ...placeholderElements], context.sourceLexicalResolution);
  placeholderElements = placeholderElements.map((element, index) => {
    const statement = statementsWithIds[index].statement;
    const block = blockContextOf(statement);
    if (block) return withBlockContext(element, statement);
    const parentToken = attr(statement.attrs, "parent");
    return parentToken
      ? {
          ...element,
          parentGroupId: resolveId(parentToken, preliminaryIndex, statement.line, diagnostics, element)
        }
      : element;
  });
  const index = createNameIndex([...existing, ...placeholderElements], context.sourceLexicalResolution);
  const elementsForExpressions = [...existing, ...placeholderElements];
  const elementIdsByStatementIndexForStages = new Map<number, ElementId>(
    [...createdIds].flatMap(([statement, id]) => {
      const statementIndex = statementIndexOf.get(statement);
      return statementIndex === undefined ? [] : [[statementIndex, id] as const];
    })
  );
  const stageDeclarations = collectTransformationStageDeclarations({
    statements: parsed.statements,
    index,
    sourceNamespace,
    sourceElementIds: elementIdsByStatementIndexForStages,
    includeStatement
  });

  const exampleStyleFor = createExampleDrawingStyleResolver(
    parsed.statements, context.stableStatementIdByIndex, sourceNamespace, rootDocumentId
  );
  const updates = new Map<ElementId, CadElement>();
  const insertions: CadElement[] = [];
  for (const { statement, type } of statementsWithIds) {
    if (statement.kind === "element" && !statement.type) continue;
    const id = createdIds.get(statement) ?? createCadElement(type, existing).id;
    const current = existing.find((element) => element.id === id);
    const base = withBlockContext(
      current ?? createCadElement(type, [...existing, ...insertions], {
        createId: () => id,
        ...(statement.name ? { authoredName: statement.name } : {})
      }),
      statement
    );
    let effectiveStatement = statement;
    if (blockContextOf(statement) && attr(statement.attrs, "parent")) {
      diagnostics.push(warning(
        statement.line,
        "ブロック内の parent= 属性は無視されます。",
        "ignored-parent-in-block"
      ));
      effectiveStatement = { ...statement, attrs: statement.attrs.filter((item) => item.key !== "parent") };
    }
    const compiled = withBlockContext(
      applyStatement(
        base,
        effectiveStatement,
        index,
        diagnostics,
        elementsForExpressions,
        index.nameContext,
        context.majorVersion,
        {
          resolveAnchor: stageAwareAnchorResolver({ stageDeclarations, statementIndex: statementIndexOf.get(statement)!,
            stagedAuthoredEndpoint: context.stagedRootScalarReferenceRoles }),
          assignedIntermediateIds: context.assignedIntermediateIds?.get(statementIndexOf.get(statement)!),
          authoredBezierKnotOwner: context.rootBezierKnotOwners?.get(statementIndexOf.get(statement)!) ??
            graphRootBezierKnotOwner(context.moduleRuntimeContext,statement,statementIndexOf.get(statement)!,context.stableStatementIdByIndex?.get(statementIndexOf.get(statement)!)),
          stagedRootScalarReferenceRoles: context.stagedRootScalarReferenceRoles
        },
        statementIndexOf.get(statement)
      ),
      statement
    );
    const styleIds = sourceStyleIdsForStatement(sourceNamespace, statement, statementIndexOf.get(statement)!, rootDocumentId);
    const exampleDrawingStyle = !isContainerElementType(compiled.type) && !elementTypesWithoutOwnDrawableGeometry.has(compiled.type)
      ? exampleStyleFor(statementIndexOf.get(statement)!) : undefined;
    const withStyle = styleIds === undefined && !exampleDrawingStyle ? compiled : {
      ...compiled,
      ...(styleIds !== undefined ? { modifierSourceIdentities: styleIds } : {}),
      ...(exampleDrawingStyle ? { exampleDrawingStyle } : {})
    };
    if (current) {
      updates.set(id, withStyle);
    } else {
      insertions.push(withStyle);
    }
  }

  const insertionIndex = documentMode
    ? 0
    : Math.min(Math.max(context.insertionIndex ?? existing.length, 0), existing.length);
  const updatedExisting = existing.map((element) => updates.get(element.id) ?? element);
  const elements = [
    ...updatedExisting.slice(0, insertionIndex),
    ...insertions,
    ...updatedExisting.slice(insertionIndex)
  ];
  const selectedElementIds = [...updates.keys(), ...insertions.map((element) => element.id)];

  const elementIdBySourceStatement = new Map<number, ElementId>();
  for (const [sourceStatement, elementId] of createdIds) {
    const sourceIndex = statementIndexOf.get(sourceStatement);
    if (sourceIndex !== undefined) elementIdBySourceStatement.set(sourceIndex, elementId);
  }
  const outputModel = buildTrackedSourceOutputModel({
    statements: parsed.statements,
    elements,
    nameIndex: createNameIndex(elements, context.sourceLexicalResolution),
    sourceNamespace,
    elementIdByStatementIndex: elementIdBySourceStatement,
    stableStatementIdByIndex: context.stableStatementIdByIndex,
    diagnostics,
    includeStatement
  });

  // nui1 has no source-derived evaluation terminator. Preview/bake callers
  // retain their explicit evaluationLimitIndex API outside the DSL compiler.
  const evaluationLimitIndex: number | undefined = undefined;

  const elementIdsByStatementIndex = new Map<number, ElementId>();
  for (const [statement, id] of createdIds) {
    const index = statementIndexOf.get(statement);
    if (index !== undefined) elementIdsByStatementIndex.set(index, id);
  }

  const transformationRecipes = compileTransformationRecipes({
    stagedAuthoredEndpoint: context.stagedRootScalarReferenceRoles,
    statements: parsed.statements,
    elements,
    index: createNameIndex(elements, context.sourceLexicalResolution),
    sourceNamespace,
    sourceElementIds: elementIdBySourceStatement,
    stableStatementIdByIndex: context.stableStatementIdByIndex,
    includeStatement,
    diagnostics
  });

  return {
    elements,
    transformationRecipes,
    documentTransformationRecipes: transformationRecipes,
    runtimeTransformationRecipes: transformationRecipes,
    modifiers,
    selectedElementId: selectedElementIds[0] ?? null,
    selectedElementIds,
    layouts: outputModel.layouts,
    printOutputs: outputModel.printOutputs,
    svgOutputs: outputModel.svgOutputs,
    evaluationLimitIndex,
    diagnostics,
    changedCount: selectedElementIds.length,
    elementIdsByStatementIndex,
    layoutIdsByStatementIndex: outputModel.layoutIdsByStatementIndex,
    outputIdsByStatementIndex: outputModel.outputIdsByStatementIndex
  };
};
