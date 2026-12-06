import type { ScalarExpressionAst } from "../scalars/expressionAst";
import type { AdditionalRecordScalarPropertyResolution } from "../scalars/recordScalarLowering";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import type { BindingSeed, SourceNamespaceBindingResolver } from "../scalars/bindingCatalog";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import type { AdditionalScalarInitializer } from "../scalars/typedDeclarationAnalysis";
import type { CadElement } from "../types/geometry";
import { constructionInputMetadata } from "./dslConstructionInputMetadata";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type { DslStatement } from "./dslTypes";
import { scalarExpressionTypeOfDslValueType } from "./dslValueTypes";

const ROOT_NUMERIC_INPUT_BINDING_PREFIX = "binding:numeric-construction-input:";
export const isRootNumericConstructionInputBinding = (id: string): boolean => id.startsWith(ROOT_NUMERIC_INPUT_BINDING_PREFIX);

/** Document scalar backing slots for referenced authored numeric constructor args.
 * The declaration owns the initializer and lexical scope; the consuming
 * expression references the slot through the existing binding graph. */
export const rootNumericConstructionInputs = ({
  statements, namespace, elementForStatement, include
}: {
  statements: readonly DslStatement[];
  namespace: SourceLexicalNamespaceIndex;
  elementForStatement: (index: number) => CadElement | undefined;
  include: (statement: DslStatement, index: number) => boolean;
}) => {
  const { scopeIndex } = namespace;
  const rootScopeId = scopeIndex.rootScopeId;
  const ordinaryScopeById = new Map<ScopeId, boolean>([[rootScopeId, true]]);
  const ordinaryScopeFor = (statementIndex: number): ScopeId | undefined => {
    const scopeId = scopeIndex.scopeOfStatement.get(statementIndex);
    if (scopeId === undefined) return undefined;
    // A plain group inside a generated, Module, or other special scope
    // still needs that scope's own binding/occurrence identity.
    const pending: ScopeId[] = [];
    let candidate: ScopeId | null = scopeId;
    let ordinary = false;
    while (candidate !== null) {
      const cached = ordinaryScopeById.get(candidate);
      if (cached !== undefined) {
        ordinary = cached;
        break;
      }
      const scope = scopeIndex.scopes.get(candidate);
      if (scope?.kind !== "group") {
        ordinaryScopeById.set(candidate, false);
        break;
      }
      pending.push(candidate);
      candidate = scope.parentId;
    }
    for (const id of pending) ordinaryScopeById.set(id, ordinary);
    return ordinary ? scopeId : undefined;
  };
  const bindingSeeds = new Map<string, BindingSeed>();
  const elementByStatement = new Map<number, CadElement | undefined>();
  const schemaElementFor = (index: number) => {
    if (!elementByStatement.has(index)) elementByStatement.set(index, elementForStatement(index));
    return elementByStatement.get(index);
  };
  const initializers = new Map<string, AdditionalScalarInitializer>();
  const resolve = (source: string, index: number) => {
    if (ordinaryScopeFor(index) === undefined) return null;
    const parsed = parseDslSourceReference(source);
    if (parsed.kind !== "valid") return null;
    const { property, occurrenceIndex, path } = parsed.reference;
    const argument = /^input\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(property ?? "")?.[1];
    if (!argument || occurrenceIndex !== null) return null;
    const lookup = resolveSourceLexicalPath(namespace, index, path);
    if (lookup.kind !== "resolved") return null;
    const { declaration } = lookup;
    const statement = statements[declaration.statementIndex];
    const ownerScopeId = ordinaryScopeFor(declaration.statementIndex);
    if (declaration.kind !== "geometry" || !statement || ownerScopeId === undefined ||
        !include(statement, declaration.statementIndex)) return null;
    const metadata = constructionInputMetadata(statement, argument, schemaElementFor(declaration.statementIndex));
    if (metadata.kind !== "number" || !metadata.authored?.source) return null;
    return { declaration, metadata, ownerScopeId };
  };
  const idFor = (owner: NonNullable<ReturnType<typeof resolve>>) =>
    ROOT_NUMERIC_INPUT_BINDING_PREFIX + JSON.stringify([owner.declaration.statementId, owner.metadata.parameterKey]);

  const recognize = (expression: string, index: number) => {
    if (!expression.includes(".input.")) return;
    const parsed = tokenizeScalarExpression(expression, { start: 0, end: expression.length });
    for (const token of parsed.tokens) {
      if (token.kind !== "geometryProperty") continue;
      const owner = resolve(expression.slice(token.span.start, token.span.end), index);
      if (!owner || !owner.metadata.authored) continue;
      const id = idFor(owner);
      if (bindingSeeds.has(id)) continue;
      const statementIndex = owner.declaration.statementIndex;
      bindingSeeds.set(id, {
        id, kind: "typed", name: id, nameSpan: null, statementIndex, sourceOrder: owner.metadata.authored.sourceSpan.start,
        effectiveScopeId: owner.ownerScopeId, visibility: { kind: "typed", scopeId: owner.ownerScopeId }, mutability: "const",
        declaredType: { kind: "number" }, declarationVersionId: id,
        resolutionMode: "preResolvedOnly", catalogOrder: "source"
      });
      initializers.set(id, { bindingId: id, raw: owner.metadata.authored.source, span: owner.metadata.authored.sourceSpan });
    }
  };
  const isScalarConst = (statement: DslStatement | undefined): statement is Extract<DslStatement, { kind: "typedDeclaration" }> =>
    statement?.kind === "typedDeclaration" && scalarExpressionTypeOfDslValueType(statement.valueType) !== null;

  statements.forEach((statement, index) => {
    if (ordinaryScopeFor(index) === undefined || !include(statement, index)) return;
    if (statement.kind === "element") {
      for (const attr of statement.attrs) {
        if (attr.value.includes(".input.") && constructionInputMetadata(statement, attr.key, schemaElementFor(index)).kind === "number") {
          recognize(attr.value, index);
        }
      }
    } else if (isScalarConst(statement)) {
      recognize(statement.initializer, index);
    }
  });

  const resolveBinding = (source: string, statementIndex: number) => {
    const statement = statements[statementIndex];
    if (!source.includes(".input.") || (statement?.kind !== "element" && !isScalarConst(statement))) return null;
    const owner = resolve(source, statementIndex);
    if (!owner) return null;
    const id = idFor(owner);
    return bindingSeeds.has(id) ? id : null;
  };
  const resolver: SourceNamespaceBindingResolver = (source, statementIndex) => {
    const bindingId = resolveBinding(source, statementIndex);
    return bindingId === null ? null : { kind: "resolved", bindingId };
  };
  // The initializer is authored by the producer, but its property use binds
  // to exactly the same private slot as an ordinary geometry consumer.
  const initializerPropertyResolver = ({ statementIndex, node }: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }): AdditionalRecordScalarPropertyResolution | null => {
    if (node.occurrenceIndex) return null;
    const name = `${node.elementName}.${node.property}`;
    const bindingId = resolveBinding(name, statementIndex);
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
  return { bindings, initializers: [...initializers.values()], resolver, initializerPropertyResolver };
};
