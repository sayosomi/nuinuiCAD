import { projectAuthoredConstructionInput, type ScalarExpressionAst } from "../scalars/expressionAst";
import type { AdditionalRecordScalarPropertyResolution, RecordScalarPropertyIssue } from "../scalars/recordScalarLowering";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { ScalarExpressionResolvedGeometryProperty } from "../scalars/typedExpressionAst";
import type { BindingSeed, SourceNamespaceBindingResolver } from "../scalars/bindingCatalog";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import type { AdditionalScalarInitializer } from "../scalars/typedDeclarationAnalysis";
import { dslValueTypeForParameterDefinition,getParameterDefinitions } from "../parameters/parameterDefinitions";
import { parameterKeyForArg } from "./dslConstructions";
import type { CadElement } from "../types/geometry";
import { constructionInputMetadata, type NumericConstructionInputSourceSite } from "./dslConstructionInputMetadata";
import { parseDslReferenceToken } from "./dslReferenceTokens";
import { indexedForGroupTemplateDeclarationsAt } from "./moduleSemanticAnalysis";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type { DslStatement } from "./dslTypes";
import { scalarExpressionTypeOfDslValueType } from "./dslValueTypes";

const ROOT_NUMERIC_INPUT_BINDING_PREFIX = "binding:numeric-construction-input:";
export const numericConstructionInputBindingIdFor = (ownerId: string, parameterKey: string): string =>
  ROOT_NUMERIC_INPUT_BINDING_PREFIX + JSON.stringify([ownerId, parameterKey]);
export const isRootNumericConstructionInputBinding = (id: string): boolean => id.startsWith(ROOT_NUMERIC_INPUT_BINDING_PREFIX);

/** The lexical/frame owner proof shared by document lowering and completion. */
export const createOrdinaryConstructionInputOwnerResolver = (
  statements: readonly DslStatement[],
  namespace: SourceLexicalNamespaceIndex,
  authoredRolePath?: true
) => {
  const { scopeIndex } = namespace;
  const rootScopeId = scopeIndex.rootScopeId;
  type InputScope = { frameId: ScopeId | null; conditional: boolean };
  const inputScopeById = new Map<ScopeId, InputScope | null>([[rootScopeId, { frameId: null, conditional: false }]]);
  const inputScopeFor = (statementIndex: number) => {
    const scopeId = scopeIndex.scopeOfStatement.get(statementIndex);
    if (scopeId === undefined) return null;
    const pending: { id: ScopeId; startsFrame: boolean; startsCondition: boolean }[] = [];
    let candidate: ScopeId | null = scopeId;
    let scopeInfo: InputScope | null = null;
    while (candidate !== null) {
      const cached = inputScopeById.get(candidate);
      if (cached !== undefined) {
        scopeInfo = cached;
        break;
      }
      const scope = scopeIndex.scopes.get(candidate);
      if (scope?.kind !== "namespace" && scope?.kind !== "forGroup" &&
          scope?.kind !== "then" && scope?.kind !== "else" && scope?.kind !== "example") {
        inputScopeById.set(candidate, null);
        break;
      }
      pending.push({
        id: candidate,
        startsFrame: scope.kind === "forGroup",
        startsCondition: scope.kind === "then" || scope.kind === "else"
      });
      candidate = scope.parentId;
    }
    // A group or loop in a separate Module, layout, or extract scope may
    // not enter this document-owned lane through an ordinary inner scope.
    for (let index = pending.length - 1; index >= 0; index--) {
      const { id, startsFrame, startsCondition } = pending[index]!;
      if (scopeInfo && (startsFrame || startsCondition)) scopeInfo = {
        frameId: startsFrame ? id : scopeInfo.frameId,
        conditional: startsCondition || scopeInfo.conditional
      };
      inputScopeById.set(id, scopeInfo);
    }
    return scopeInfo ? { scopeId, ...scopeInfo } : null;
  };
  return (elementName: string, indexed: boolean, index: number) => {
    const use = inputScopeFor(index);
    if (!use || (indexed && use.frameId !== null)) return null;
    const path = parseDslReferenceToken(elementName);
    const lookup = resolveSourceLexicalPath(namespace, index, path, { authoredRolePath });
    const candidates = indexed && lookup.kind === "undefined"
      ? indexedForGroupTemplateDeclarationsAt(namespace, statements, index, elementName, null).declarations
      : [];
    const declaration = lookup.kind === "resolved" ? lookup.declaration : candidates.length === 1 ? candidates[0] : undefined;
    if (!declaration || declaration.kind !== "geometry") return null;
    const owner = inputScopeFor(declaration.statementIndex);
    if (!owner || (indexed ? owner.frameId === null : owner.frameId !== use.frameId)) return null;
    return { declaration, ownerScopeId: owner.scopeId, frameId: owner.frameId, conditional: owner.conditional };
  };
};

/** Document scalar backing slots for referenced authored numeric constructor args.
 * The declaration owns the initializer and lexical scope; the consuming
 * expression references the slot through the existing binding graph. */
export const rootNumericConstructionInputs = ({
  statements, namespace, elementForStatement, include, stagedRootScalarReferenceRoles
}: {
  statements: readonly DslStatement[];
  namespace: SourceLexicalNamespaceIndex;
  elementForStatement: (index: number) => CadElement | undefined;
  include: (statement: DslStatement, index: number) => boolean;
  stagedRootScalarReferenceRoles?: true;
}) => {
  const resolveOwner = createOrdinaryConstructionInputOwnerResolver(statements, namespace, stagedRootScalarReferenceRoles);
  let requiresControlExecution = false;
  const bindingSeeds = new Map<string, BindingSeed>();
  const elementByStatement = new Map<number, CadElement | undefined>();
  const schemaElementFor = (index: number) => {
    if (!elementByStatement.has(index)) elementByStatement.set(index, elementForStatement(index));
    return elementByStatement.get(index);
  };
  const initializers = new Map<string, AdditionalScalarInitializer>();
  const sourceSites: NumericConstructionInputSourceSite[] = [];
  type PropertySite = {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  };
  const resolve = (elementName: string, property: string, indexed: boolean, index: number) => {
    const argument = /^input\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(property)?.[1];
    if (!argument) return null;
    const resolved = resolveOwner(elementName, indexed, index);
    if (!resolved) return null;
    const { declaration, ownerScopeId, frameId, conditional } = resolved;
    const statement = statements[declaration.statementIndex];
    if (!statement || !include(statement, declaration.statementIndex)) return null;
    const element = schemaElementFor(declaration.statementIndex);
    const slotOwnerId = frameId === null ? declaration.statementId : element?.id;
    if (!slotOwnerId) return null;
    const metadata = constructionInputMetadata(statement, argument, element);
    return { declaration, metadata, ownerScopeId, frameId, conditional, argument, element, slotOwnerId };
  };
  // Frame slots use the compiled author's template id, not the generated
  // clone id, so each evaluator can verify the same member-owner tuple.
  const idFor = (owner: NonNullable<ReturnType<typeof resolve>>, parameterKey: string) =>
    numericConstructionInputBindingIdFor(owner.slotOwnerId, parameterKey);

  const inputMarker = stagedRootScalarReferenceRoles ? "#input#" : ".input.";
  const recognize = (expression: string, index: number, start: number | undefined) => {
    if (!expression.includes(inputMarker)) return;
    const { ast } = parseScalarExpression(expression, { start: 0, end: expression.length }, { rolePostfix: stagedRootScalarReferenceRoles });
    const add = (node: PropertySite["node"]) => {
      const owner = resolve(node.elementName, node.property, node.occurrenceIndex !== undefined, index);
      if (owner?.metadata.kind !== "number" || !owner.metadata.authored?.source) return;
      if (start !== undefined) sourceSites.push({
        statementIndex: index,
        memberSpan: { start: start + node.propertySpan.end - owner.argument.length, end: start + node.propertySpan.end },
        receiverSpan:{start:start+node.elementNameSpan.start,end:start+node.elementNameSpan.end},
        ownerStatementIndex: owner.declaration.statementIndex,
        argument: owner.argument
      });
      const id = idFor(owner, owner.metadata.parameterKey);
      if (bindingSeeds.has(id)) return;
      const statementIndex = owner.declaration.statementIndex;
      // A branch-owned initializer must only run when the statement
      // condition selects it, just like an ordinary branch-local const.
      if (owner.frameId !== null || owner.conditional) requiresControlExecution = true;
      bindingSeeds.set(id, {
        id, kind: "typed", name: id, nameSpan: null, statementIndex, sourceOrder: owner.metadata.authored.sourceSpan.start,
        effectiveScopeId: owner.ownerScopeId, visibility: { kind: "typed", scopeId: owner.ownerScopeId }, mutability: "const",
        declaredType: { kind: "number" }, declarationVersionId: id,
        resolutionMode: "preResolvedOnly", catalogOrder: "source"
      });
      initializers.set(id, {
        bindingId: id, raw: owner.metadata.authored.source, span: owner.metadata.authored.sourceSpan,
        sourceAuthoredExpression: stagedRootScalarReferenceRoles ? "numericConstructionInput" : undefined
      });
    };
    const visit = (node: ScalarExpressionAst): void => {
      switch (node.kind) {
        case "referenceAccess": {
          const projected = projectAuthoredConstructionInput(node);
          if (projected) add(projected);
          // The outer access may be a collection read or another role.
          // Its index expressions still own independent input reads.
          visit(node.receiver);
          for (const postfix of node.postfix) if (postfix.kind === "index") visit(postfix.index);
          break;
        }
        case "geometryProperty": add(node); if (node.occurrenceIndex) visit(node.occurrenceIndex); break;
        case "collectionIndex": visit(node.index); break;
        case "recordFieldCollectionIndex": visit(node.receiver); visit(node.index); break;
        case "optionalMember": visit(node.receiver); break;
        case "group": visit(node.expression); break;
        case "unary": visit(node.operand); break;
        case "binary": visit(node.left); visit(node.right); break;
        case "valueIf": visit(node.condition); visit(node.thenBranch); if (node.elseBranch) visit(node.elseBranch); break;
        case "valueMatch": visit(node.scrutinee); node.arms.forEach(arm => visit(arm.expression)); break;
        case "call": node.args.forEach(arg => visit(arg.expression)); break;
      }
    };
    if (ast) visit(ast);
  };
  const isScalarConst = (statement: DslStatement | undefined): statement is Extract<DslStatement, { kind: "typedDeclaration" }> =>
    statement?.kind === "typedDeclaration" && scalarExpressionTypeOfDslValueType(statement.valueType) !== null;

  statements.forEach((statement, index) => {
    if (!include(statement, index)) return;
    if (statement.kind === "element") {
      const candidates=statement.attrs.filter(attr=>attr.value.includes(inputMarker));
      if(!candidates.length)return;
      const element=schemaElementFor(index);
      if(!element)return;
      // The producer input must be numeric, but a consumer expression can
      // produce any scalar kind (comparison, conditional choice/text, etc.).
      // Use the same declared parameter schema as property binding, not the
      // input producer's number-only metadata to classify its readers.
      const scalarKeys=new Set(getParameterDefinitions(element).filter(definition=>
        scalarExpressionTypeOfDslValueType(dslValueTypeForParameterDefinition(definition))!==null
      ).map(definition=>definition.key));
      for(const attr of candidates)if(scalarKeys.has(parameterKeyForArg(element.type,attr.key)))recognize(attr.value,index,attr.valueStart);
    } else if (isScalarConst(statement)) {
      recognize(statement.initializer, index, statement.payloadSpans.initializer?.start);
    }
  });

  const ownerAt = ({ statementIndex, node }: PropertySite) => {
    const statement = statements[statementIndex];
    if (statement?.kind !== "element" && !isScalarConst(statement)) return null;
    return resolve(node.elementName, node.property, node.occurrenceIndex !== undefined, statementIndex);
  };
  const bindingFor = (owner: ReturnType<typeof resolve>) => {
    if (owner?.metadata.kind !== "number" || !owner.metadata.authored?.source) return null;
    const id = idFor(owner, owner.metadata.parameterKey);
    return bindingSeeds.has(id) ? id : null;
  };
  const resolveUnindexedSlot = (elementName: string, property: string, statementIndex: number) => {
    const statement = statements[statementIndex];
    if (statement?.kind !== "element" && !isScalarConst(statement)) return null;
    const owner = resolve(elementName, property, false, statementIndex);
    const bindingId = bindingFor(owner);
    if (!bindingId || owner?.metadata.kind !== "number" || !owner.metadata.authored) return null;
    return {
      documentBindingId: bindingId,
      statementId: owner.declaration.statementId,
      statementIndex: owner.declaration.statementIndex
    };
  };
  const resolver: SourceNamespaceBindingResolver = (source, statementIndex) => {
    const split = source.indexOf(".input.");
    if (split < 0) return null;
    const slot = resolveUnindexedSlot(source.slice(0, split), source.slice(split + 1), statementIndex);
    return slot ? { kind: "resolved", bindingId: slot.documentBindingId } : null;
  };
  const occurrenceProperty = (site: PropertySite): ScalarExpressionResolvedGeometryProperty | null => {
    if (!site.node.occurrenceIndex) return null;
    const owner = ownerAt(site);
    const bindingId = bindingFor(owner);
    if (owner?.metadata.kind !== "number" || !bindingId) return null;
    return owner.element ? {
      kind: "forGroupOccurrence", templateElementId: owner.element.id,
      property: `input.${owner.metadata.parameterKey}`, inputBindingId: bindingId,
      targetSourceOrder: owner.declaration.statementIndex, index: null, type: { kind: "number" }
    } : null;
  };
  const issueFor = (owner: NonNullable<ReturnType<typeof ownerAt>>, node: PropertySite["node"]): RecordScalarPropertyIssue | null => {
    const { metadata, argument } = owner;
    if (metadata.kind === "geometry" || (metadata.kind === "number" && metadata.authored !== undefined)) return null;
    const code = metadata.kind === "number" ? "construction-input-omitted" : metadata.kind === "unknown"
      ? "construction-input-unknown" : "construction-input-unsupported";
    const target = stagedRootScalarReferenceRoles
      ? `${node.elementName}#input#${argument}` : `${node.elementName}.input.${argument}`;
    const message = code === "construction-input-omitted" ? `構築引数「${target}」は明示的に指定されていません。`
      : code === "construction-input-unknown" ? `構築引数「${target}」は存在しません。`
      : `構築引数「${target}」は数値の構築入力として参照できません。`;
    return {
      code, message,
      span: { start: node.propertySpan.end - argument.length, end: node.propertySpan.end },
      presentation: { key: `diagnostic.${code}`, parameters: { target } }
    };
  };
  const propertyIssue = ({ statementIndex, node }: PropertySite): RecordScalarPropertyIssue | null => {
    const owner = ownerAt({ statementIndex, node });
    return owner ? issueFor(owner, node) : null;
  };
  // The initializer is authored by the producer, but its property use binds
  // to exactly the same private slot as an ordinary geometry consumer.
  const initializerPropertyResolver = ({ statementIndex, node }: PropertySite): AdditionalRecordScalarPropertyResolution | null => {
    const name = `${node.elementName}.${node.property}`;
    const owner = ownerAt({ statementIndex, node });
    if (!owner) return null;
    const issue = issueFor(owner, node);
    if (issue) return { resolution: { kind: "resolvedType", bindingId: null, type: null }, issue };
    if (node.occurrenceIndex) return null;
    const bindingId = bindingFor(owner);
    if (bindingId === null) return null;
    return {
      resolution: { kind: "resolvedType", bindingId, type: { kind: "number" } },
      dependency: { name, bindingId, span: node.span }
    };
  };
  const nextOrder = new Map<number, number>();
  const bindings = [...bindingSeeds.values()].sort((a, b) => a.statementIndex - b.statementIndex || a.sourceOrder - b.sourceOrder)
    .map(seed => {
      const sourceOrder = nextOrder.get(seed.statementIndex) ?? 0;
      nextOrder.set(seed.statementIndex, sourceOrder + 1);
      return { ...seed, sourceOrder };
    });
  return { bindings, resolveUnindexedSlot, initializers: [...initializers.values()], resolver, initializerPropertyResolver, occurrenceProperty, propertyIssue, requiresControlExecution, sourceSites };
};
