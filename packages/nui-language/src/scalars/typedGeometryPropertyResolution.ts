// Resolves typed-scalar geometry reads once, while the compiled element names
// && source order are still available. Runtimes consume only this stable IR.
import { normalizeNumericExpressionInput } from "../geometry/numericExpressions";
import { tokenize } from "../geometry/numericExpressionParser";
import {
  numericGeometryPropertySupportedByStaticTarget,
  numericGeometryStaticTargetForElementInDocument,
  sourceNumericGeometryPropertyForStaticTarget,
  sourceNumericGeometryPropertyFromSelectors
} from "../geometry/numericGeometryProperties";
import { createElementNameContext, resolveElementName } from "../model/elementNames";
import type { ElementNameContext } from "../model/elementNames";
import { elementTypesWithoutOwnDrawableGeometry } from "../model/elementActivity";
import { isContainerElementType } from "../model/containers";
import { styleReadPropertyType } from "../model/drawingModifierInspection";
import { findParameterDefinition, scalarTypeForParameterDefinition } from "../parameters/parameterDefinitions";
import type { CadElement, ElementId } from "../types/geometry";
import { matchesAuthoredIndexedGeometryProperty, projectAuthoredIndexedGeometryProperty, type ScalarExpressionAst } from "./expressionAst";
import type { DslDiagnosticPresentation } from "../dsl/dslTypes";
import type { ScalarExpressionResolvedGeometryProperty } from "./typedExpressionAst";
import type { TransformationStageSelection } from "../dsl/transformationRecipes";
import { parseDslReferenceToken } from "../dsl/dslReferenceTokens";
import { resolveModuleLexicalDeclaration } from "../dsl/moduleLexicalResolution";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "../dsl/sourceLexicalNamespaceIndex";
import { resolveRecordMember } from "../dsl/recordSemanticAnalysis";
import { scopeChain } from "./lexicalScopeIndex";
import type { BindingCatalog } from "./bindingCatalog";
import type { ScalarExpressionType } from "./types";

export type GeometryPropertyResolutionIssue = {
  span: { start: number; end: number };
  message: string;
  /** A compiler-proven authored geometry operand, not an inferred name. */
  cause?: "authored-geometry-reference";
  presentation?: DslDiagnosticPresentation;
};

export type TypedGeometryPropertyResolutionContext = {
  currentElement?: Pick<CadElement, "parentGroupId">;
  /** A drawable's numeric construction runs by geometry dependency, not text position. */
  allowLaterAuthoredGeometryReceiver?: true;
  /** Canonical owner lookup for an authored receiver or its one named member,
   * never a search by model id or a reinterpretation of member separators. */
  resolveAuthoredGeometryReceiver?: (
    receiver: Extract<ScalarExpressionAst, { kind: "reference" }>,
    member?: { name: string; nameRange: GeometryPropertyResolutionIssue["span"] }
  ) => ElementId | null;
  /** undefined: not a lexical statement-for binder; null: unsupported property for its exact type. */
  resolveAuthoredGeometryIterationProperty?: (
    receiver: Extract<ScalarExpressionAst, { kind: "reference" }>,
    property: "x" | "y" | "length"
  ) => Extract<ScalarExpressionResolvedGeometryProperty, { kind: "geometryValueForBinder" }> | null | undefined;
  pendingAuthoredModuleProperties?: ReadonlyMap<number, Extract<ScalarExpressionResolvedGeometryProperty, { kind: "pendingAuthoredModuleProperty" }>>;
  nameContext?: ElementNameContext;
  /** Proven result constraint at this initializer root. Not a constraint on its children. */
  expectedInitializerType?: ScalarExpressionType | null;
  /** Canonical lexical/nominal evidence for diagnostics on rejected authored access. */
  authoredRecordDiagnostics?: {
    namespace: SourceLexicalNamespaceIndex;
    catalog: Pick<BindingCatalog, "scopeIndex" | "sourceNamespaceBindingResolver" | "bindingsById">;
  };
  /** Closed frontend hook for geometry values not represented in the current
   * document's CadElement list, such as a document-qualified Module export. */
  additionalGeometryPropertyResolver?: (input: {
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }) => ScalarExpressionResolvedGeometryProperty | null;
  /** Numeric construction slots can consume a proven direct collection
   * receiver. Typed declarations have a separate authored-member owner. */
  allowDirectAuthoredCollectionLength?: true;
  /** Closed scalar-record frontend hook. A claimed property is rewritten by
   * the record lowering owner and must not fall through to CAD element-name
   * diagnostics during the shared geometry-property sweep. */
  additionalScalarPropertyResolver?: (input: {
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }) => boolean;
  /** Source-order position of the expression owner. Geometry reads must point
   * strictly earlier in document order. */
  currentSourceOrder?: number;
  /** Geometry-property occurrences already claimed as direct builtin geometry
   * operands are owned by the geometry builtin resolver, not this numeric
   * property resolver. */
  skipPropertySpanStarts?: ReadonlySet<number>;
  /** Compiler-owned transformation stage namespace. */
  resolveStageSelection?: (input: {
    elementId: ElementId;
    useStatementIndex: number;
    members: readonly string[];
  }) => TransformationStageSelection;
};

const normalizedReference = (
  elementName: string,
  property: string,
  elements: readonly CadElement[],
  currentElement: Pick<CadElement, "parentGroupId"> | undefined,
  nameContext: ElementNameContext
) => {
  try {
    const resolved = resolveElementName({ token: elementName, elements: [...elements], currentElement, context: nameContext });
    if (resolved.status !== "resolved") return null;
    const tokens = tokenize(normalizeNumericExpressionInput(`${resolved.element.id}.${property}`, []));
    return tokens.length === 1 && tokens[0].type === "reference" ? tokens[0] : null;
  } catch {
    return null;
  }
};

const choiceGeometryPropertyTypeFor = (
  element: CadElement | undefined,
  property: string
) => {
  const definition = element ? findParameterDefinition(element, property) : undefined;
  const type = scalarTypeForParameterDefinition(definition);
  return type?.kind === "choice" ? type : null;
};

/** Use the exact current lexical statement-for slot in both scalar frontends.
 * The same materialized loop element owns this binding during evaluation. */
export const authoredGeometryIterationPropertyResolver = (
  sourceNamespace: SourceLexicalNamespaceIndex,
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>,
  statementIndex: number
): NonNullable<TypedGeometryPropertyResolutionContext["resolveAuthoredGeometryIterationProperty"]> =>
  (receiver, property) => {
    const path = parseDslReferenceToken(receiver.name);
    if (path.absolute || path.segments.length !== 1) return undefined;
    const scopeIndex = sourceNamespace.scopeIndex;
    const scope = scopeIndex.scopeOfStatement.get(statementIndex);
    if (!scope) return undefined;
    const name = path.segments[0]!;
    const activeSlot = scopeChain(scopeIndex, scope)
      .map(id => scopeIndex.forGroupIterationSlots.get(id))
      .find(slot => slot?.name === name);
    if (!activeSlot) return undefined;
    if (!elementIdByStatementIndex.has(activeSlot.statementIndex)) return null;
    const lookup = resolveModuleLexicalDeclaration({
      sourceNamespace, stableStatementIdByIndex: elementIdByStatementIndex
    }, statementIndex, name);
    if (lookup.kind !== "iteration") return undefined;
    const type = lookup.valueType?.kind;
    if (property === "length" ? type !== "line" && type !== "path" : type !== "point") return null;
    return {
      kind: "geometryValueForBinder", binderId: `binding:iteration:${lookup.statementId}`,
      property, targetSourceOrder: lookup.statementIndex, type: { kind: "number" }
    };
  };

export const resolveGeometryPropertyMetadata = (
  expression: ScalarExpressionAst,
  elements: readonly CadElement[],
  sourceOrderByElementId: ReadonlyMap<ElementId, number>,
  context?: TypedGeometryPropertyResolutionContext
): {
  geometryPropertyReferences: ReadonlyMap<number, ScalarExpressionResolvedGeometryProperty | null>;
  issues: readonly GeometryPropertyResolutionIssue[];
} => {
  const issues: GeometryPropertyResolutionIssue[] = [];
  const geometryPropertyReferences = new Map<number, ScalarExpressionResolvedGeometryProperty | null>();
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const nameContext = context?.nameContext ?? createElementNameContext([...elements]);
  const localBinders = new Set<string>();
  const visit = (input: ScalarExpressionAst): void => {
    let node = input;
    let authoredElement: CadElement | undefined;
    let authoredStyleType: ReturnType<typeof styleReadPropertyType> = null;
    const indexed = input.kind === "referenceAccess" ? projectAuthoredIndexedGeometryProperty(input)
      : input.kind === "geometryProperty" && input.authoredIndexed ? input : null;
    if (indexed) {
      if (context?.skipPropertySpanStarts?.has(input.span.start)) return;
      const proof = context?.additionalGeometryPropertyResolver?.({ node: indexed });
      if ((proof?.kind === "geometryCollectionIndex" || proof?.kind === "forGroupOccurrence") &&
          matchesAuthoredIndexedGeometryProperty(indexed, proof)) {
        geometryPropertyReferences.set(input.span.start, proof);
      } else {
        geometryPropertyReferences.set(input.span.start, null);
        issues.push({ span: indexed.propertySpan, message: "数値ジオメトリ属性と受け手が一致しません。",
          cause: "authored-geometry-reference" });
      }
      if (indexed.occurrenceIndex) visit(indexed.occurrenceIndex);
      return;
    }
    if (input.kind === "referenceAccess") {
      if (context?.skipPropertySpanStarts?.has(input.span.start)) return;
      const { receiver, postfix } = input;
      const leading = postfix[0];
      const member = leading?.kind === "member" && !leading.optional ? leading : undefined;
      const first = postfix[member ? 1 : 0];
      const reject = (span: GeometryPropertyResolutionIssue["span"]): void => {
        geometryPropertyReferences.set(input.span.start, null);
        issues.push({ span, message: "ジオメトリ属性と受け手が一致しません。",
          ...(receiver.kind === "reference" && first?.kind === "geometry" && !first.optional
            ? { cause: "authored-geometry-reference" as const } : {}) });
      };
      if (context?.allowDirectAuthoredCollectionLength && receiver.kind === "reference" &&
          !receiver.localArgumentDotSpan && !receiver.name.includes("::") && !localBinders.has(receiver.name) &&
          member?.name === "length" && postfix.length === 1) {
        const proof = context?.additionalGeometryPropertyResolver?.({ node: {
          kind: "geometryProperty", span: input.span, elementName: receiver.name, elementNameSpan: receiver.nameSpan,
          property: "length", propertySpan: member.nameRange
        } });
        if (proof?.kind === "collection") {
          geometryPropertyReferences.set(input.span.start, proof);
          return;
        }
      }
      if (receiver.kind !== "reference" || receiver.localArgumentDotSpan || first?.kind !== "geometry") {
        const span = leading && leading.kind !== "index" ? leading.markerRange : receiver.span;
        // Keep the original read rejected. On a non-optional member chain,
        // check the declaration-backed geometry and the same property table
        // used by the successful '#' route before giving a spelling example.
        if (input === expression && context?.expectedInitializerType?.kind === "number" &&
            receiver.kind === "reference" && !receiver.localArgumentDotSpan && !localBinders.has(receiver.name) &&
            member && postfix.every(part => part.kind === "member" && !part.optional)) {
          const names = postfix.flatMap(part => part.kind === "member" ? [part.name] : []);
          for (const memberCount of [0, 1] as const) {
            const geometryNames = names.slice(memberCount);
            if (!geometryNames.length) continue;
            const elementId = context?.resolveAuthoredGeometryReceiver?.(receiver, memberCount ? member : undefined);
            const element = elementId == null ? undefined : elementsById.get(elementId);
            const targetOrder = element && sourceOrderByElementId.get(element.id);
            const useOrder = context?.currentSourceOrder;
            if (!element || targetOrder === undefined || useOrder === undefined ||
                (targetOrder === useOrder || (targetOrder > useOrder && !context?.allowLaterAuthoredGeometryReceiver))) continue;
            const property = sourceNumericGeometryPropertyForStaticTarget(
              numericGeometryStaticTargetForElementInDocument(element, elements), geometryNames
            );
            if (!property) continue;
            const reference = `${receiver.name}.${names.join(".")}`;
            const correction = `${receiver.name}${memberCount ? `.${member.name}` : ""}#${geometryNames.join("#")}`;
            geometryPropertyReferences.set(input.span.start, null);
            issues.push({ span, message: `図形の属性には「#」を使います。${reference} → ${correction}`,
              presentation: { key: "diagnostic.reference-separator-geometry-property", parameters: { reference, correction } } });
            return;
          }
        }
        reject(span);
        return;
      }
      if (!member && !receiver.localArgumentDotSpan && !localBinders.has(receiver.name) &&
          first.kind === "geometry" && !first.optional && postfix.length === 1 &&
          context?.authoredRecordDiagnostics && context.currentSourceOrder !== undefined) {
        const { namespace, catalog } = context.authoredRecordDiagnostics;
        const record = resolveSourceLexicalPath(namespace, context.currentSourceOrder, parseDslReferenceToken(receiver.name));
        const analysis = namespace.recordSemanticAnalysis;
        const value = record.kind === "resolved" && record.declaration.kind === "recordValue"
          ? analysis?.valuesByStatementId.get(record.declaration.statementId) : undefined;
        const definition = value?.typeIdentity && value.declaredValueType?.kind === "record"
          ? analysis?.definitionsByStatementId.get(value.typeIdentity) : undefined;
        const field = definition && resolveRecordMember(definition,
          identity => analysis?.definitionsByStatementId.get(identity), first.name);
        const expectedKind = input === expression ? context.expectedInitializerType?.kind : undefined;
        if ((expectedKind === "number" || expectedKind === "boolean" || expectedKind === "string") &&
            field?.type?.kind === expectedKind && !field.property) {
          const correction = `${receiver.name}.${first.name}`;
          const scopeId = catalog.scopeIndex.scopeOfStatement.get(context.currentSourceOrder) ?? catalog.scopeIndex.rootScopeId;
          const resolved = catalog.sourceNamespaceBindingResolver?.(correction, context.currentSourceOrder, scopeId);
          if (resolved?.kind === "resolved" && resolved.declarationKind === "recordValue" &&
              catalog.bindingsById.get(resolved.bindingId)?.kind === "typed") {
            const reference = `${receiver.name}#${first.name}`;
            geometryPropertyReferences.set(input.span.start, null);
            issues.push({ span: receiver.nameSpan, message: `レコードのフィールドには「.」を使います。${reference} → ${correction}`,
              presentation: { key: "diagnostic.reference-separator-record-field", parameters: { reference, correction } } });
            return;
          }
        }
      }
      const selectors: Array<string | number> = [];
      for (const part of postfix.slice(member ? 1 : 0)) {
        if (part.kind === "geometry" && !part.optional) selectors.push(part.name);
        else if (part.kind === "index" && part.index.kind === "numberLiteral") selectors.push(part.index.value);
        else {
          reject(part.kind === "index" ? part.range : part.markerRange);
          return;
        }
      }
      const axis = selectors.length === 1 ? selectors[0] : undefined;
      if (!member && !localBinders.has(receiver.name) && (axis === "x" || axis === "y" || axis === "length")) {
        const iteration = context?.resolveAuthoredGeometryIterationProperty?.(receiver, axis);
        if (iteration === null) {
          reject(receiver.nameSpan);
          return;
        }
        if (iteration) {
          geometryPropertyReferences.set(input.span.start, iteration);
          return;
        }
      }
      const pending = member && context?.pendingAuthoredModuleProperties?.get(input.span.start);
      if (pending) {
        geometryPropertyReferences.set(input.span.start, pending);
        return;
      }
      const elementId = context?.resolveAuthoredGeometryReceiver?.(receiver, member);
      authoredElement = elementId == null ? undefined : elementsById.get(elementId);
      const useOrder = context?.currentSourceOrder;
      const targetOrder = authoredElement && sourceOrderByElementId.get(authoredElement.id);
      if (!authoredElement && useOrder !== undefined && !localBinders.has(receiver.name)) {
        const property = sourceNumericGeometryPropertyFromSelectors(selectors);
        const endpoint = property ? /^(start|end)Point\.([xy])$/.exec(property) : null;
        const proof = property ? context?.additionalGeometryPropertyResolver?.({ node: {
          kind: "geometryProperty", span: input.span, elementName: receiver.name, elementNameSpan: receiver.nameSpan,
          property: `${member ? `${member.name}.` : ""}${endpoint ? `${endpoint[1]}.${endpoint[2]}` : property}`,
          propertySpan: { start: first.nameRange.start, end: input.span.end }
        } }) : null;
        // The exact value identity defines this dependency's execution
        // order, even when its declaration occurs later in Source.
        if (((!member && proof?.kind === "geometryValue") || proof?.kind === "geometryCarry") && proof.targetSourceOrder !== useOrder &&
            proof.property === (endpoint ? endpoint[2] : property) && proof.pointKey === endpoint?.[1]) {
          geometryPropertyReferences.set(input.span.start, proof);
          return;
        }
      }
      if (!authoredElement || useOrder === undefined || targetOrder === undefined ||
          (targetOrder === useOrder || (targetOrder > useOrder && !context?.allowLaterAuthoredGeometryReceiver))) {
        reject(member?.nameRange ?? receiver.nameSpan);
        return;
      }
      const propertySpan = { start: first.nameRange.start, end: input.span.end };
      const candidate = selectors.length === 1 && typeof selectors[0] === "string" ? selectors[0] : undefined;
      const styleKey = selectors.length === 2 && selectors[0] === "style" && typeof selectors[1] === "string"
        ? `style.${selectors[1]}`
        : undefined;
      if (styleKey && !isContainerElementType(authoredElement.type) &&
          !elementTypesWithoutOwnDrawableGeometry.has(authoredElement.type)) {
        authoredStyleType = styleReadPropertyType(styleKey);
      }
      const property = (authoredStyleType ? styleKey : undefined) ?? sourceNumericGeometryPropertyForStaticTarget(
        numericGeometryStaticTargetForElementInDocument(authoredElement, elements), selectors
      ) ?? (candidate && choiceGeometryPropertyTypeFor(authoredElement, candidate) ? candidate : undefined);
      if (!property) {
        reject(propertySpan);
        return;
      }
      const elementName = member ? `${receiver.name}.${member.name}` : receiver.name;
      const elementNameSpan = member ? { start: receiver.nameSpan.start, end: member.nameRange.end } : receiver.nameSpan;
      node = { kind: "geometryProperty", span: input.span, elementName, elementNameSpan, property, propertySpan };
    }

    if (node.kind === "geometryProperty") {
      if (context?.skipPropertySpanStarts?.has(node.span.start)) return;
      const additional = authoredElement ? null : context?.additionalGeometryPropertyResolver?.({ node });
      if (additional) {
        geometryPropertyReferences.set(node.span.start, additional);
        if (node.occurrenceIndex) visit(node.occurrenceIndex);
        return;
      }
      if (!authoredElement && context?.additionalScalarPropertyResolver?.({ node })) {
        geometryPropertyReferences.set(node.span.start, null);
        return;
      }
      const reference = authoredElement ? { elementId: authoredElement.id } : normalizedReference(
        node.elementName,
        node.property,
        elements,
        context?.currentElement,
        nameContext
      );
      if (!reference) {
        geometryPropertyReferences.set(node.span.start, null);
        issues.push({
          span: node.elementNameSpan,
          message: `要素「${node.elementName}」を一意に解決できません。`,
          presentation: { key: "diagnostic.geometry-property-invalid", parameters: { target: `${node.elementName}.${node.property}` } }
        });
        return;
      }
      // Numeric normalization is intentionally retained as the canonical
      // property parser, but an authored name can equal a generated/explicit
      // element id (for example `id: AB`). In that case the numeric normalizer's
      // later bare-token pass can produce a stale id; recover the already
      // resolved source name before applying schema typing.
      const targetElement = elementsById.get(reference.elementId) ?? (() => {
        const resolved = resolveElementName({ token: node.elementName, elements: [...elements], currentElement: context?.currentElement, context: nameContext });
        return resolved.status === "resolved" ? resolved.element : undefined;
      })();
      const targetElementId = targetElement?.id ?? reference.elementId;
      if (context?.resolveStageSelection && context.currentSourceOrder === undefined) throw new Error("geometry property binding requires its source use position");
      const stageSelection = context?.resolveStageSelection?.({
        elementId: targetElementId,
        useStatementIndex: context.currentSourceOrder!,
        members: node.property.split(".")
      }) ?? { stagePath: ["final"], propertyPath: node.property.split(".") };
      const property = stageSelection.propertyPath.join(".");
      if (!property) {
        geometryPropertyReferences.set(node.span.start, null);
        return;
      }
      const type = authoredStyleType ?? (numericGeometryPropertySupportedByStaticTarget(
        targetElement
          ? numericGeometryStaticTargetForElementInDocument(targetElement, elements)
          : null,
        property
      )
        ? { kind: "number" as const }
        : choiceGeometryPropertyTypeFor(targetElement, property));
      if (!type) {
        geometryPropertyReferences.set(node.span.start, null);
        issues.push({
          span: node.propertySpan,
          message: `要素プロパティ「${property}」は公開されたgeometry propertyとして使用できません。`,
          presentation: { key: "diagnostic.geometry-property-invalid", parameters: { target: `${node.elementName}.${property}` } }
        });
        return;
      }
      const targetSourceOrder = sourceOrderByElementId.get(targetElementId);
      if (targetSourceOrder === undefined) {
        geometryPropertyReferences.set(node.span.start, null);
        issues.push({
          span: node.elementNameSpan,
          message: `要素「${node.elementName}」のsource orderを解決できません。`,
          presentation: { key: "diagnostic.geometry-property-invalid", parameters: { target: `${node.elementName}.${node.property}` } }
        });
        return;
      }
      const isForGroupTemplate = (() => {
        let parentId = targetElement?.parentGroupId;
        const visited = new Set<ElementId>();
        while (parentId && !visited.has(parentId)) {
          visited.add(parentId);
          const parent = elementsById.get(parentId);
          if (!parent) return false;
          if (parent.type === "forGroup") return true;
          parentId = parent.parentGroupId;
        }
        return false;
      })();
      if (isForGroupTemplate && targetElement) {
        const pointPath = /^(start|end)\.(x|y)$/.exec(property);
        geometryPropertyReferences.set(node.span.start, {
          kind: "forGroupOccurrence",
          templateElementId: targetElementId,
          property: pointPath ? pointPath[2]! : property,
          targetSourceOrder,
          index: null,
          ...(pointPath ? { pointKey: pointPath[1] } : {}),
          stagePath: stageSelection.stagePath,
          type
        });
        return;
      }
      geometryPropertyReferences.set(node.span.start, {
        elementId: targetElementId,
        property,
        stagePath: stageSelection.stagePath,
        targetSourceOrder,
        type
      });
      return;
    }
    if (node.kind === "unary") { visit(node.operand); return; }
    if (node.kind === "binary") { visit(node.left); visit(node.right); return; }
    if (node.kind === "group") { visit(node.expression); return; }
    if (node.kind === "valueIf") { visit(node.condition); visit(node.thenBranch); if (node.elseBranch) visit(node.elseBranch); return; }
    if (node.kind === "valueMatch") {
      visit(node.scrutinee);
      for (const arm of node.arms) {
        const binder = arm.binder && !localBinders.has(arm.binder) ? arm.binder : undefined;
        if (binder) localBinders.add(binder);
        visit(arm.expression);
        if (binder) localBinders.delete(binder);
      }
      return;
    }
    if (node.kind === "call") {
      node.args.forEach((argument) => visit(argument.expression));
    }
  };
  visit(expression);
  return { geometryPropertyReferences, issues };
};
