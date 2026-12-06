import type { ScalarExpressionAst } from "../scalars/expressionAst";
import type { AdditionalRecordScalarPropertyResolution } from "../scalars/recordScalarLowering";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";
import type { BindingSeed, SourceNamespaceBindingResolver } from "../scalars/bindingCatalog";
import type { AdditionalScalarInitializer } from "../scalars/typedDeclarationAnalysis";
import type { CadElement } from "../types/geometry";
import { constructionInputMetadata } from "./dslConstructionInputMetadata";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type { DslStatement } from "./dslTypes";

const ROOT_NUMERIC_INPUT_BINDING_PREFIX = "binding:numeric-construction-input:";
export const isRootNumericConstructionInputBinding = (id: string): boolean => id.startsWith(ROOT_NUMERIC_INPUT_BINDING_PREFIX);

/** Root scalar backing slots for referenced authored numeric constructor args.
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
  const scopeId = namespace.scopeIndex.rootScopeId;
  const bindingSeeds = new Map<string, BindingSeed>();
  const elementByStatement = new Map<number, CadElement | undefined>();
  const schemaElementFor = (index: number) => {
    if (!elementByStatement.has(index)) elementByStatement.set(index, elementForStatement(index));
    return elementByStatement.get(index);
  };
  const initializers = new Map<string, AdditionalScalarInitializer>();
  const resolve = (source: string, index: number) => {
    if (namespace.scopeIndex.scopeOfStatement.get(index) !== scopeId) return null;
    const parsed = parseDslSourceReference(source);
    if (parsed.kind !== "valid") return null;
    const { property, occurrenceIndex, path } = parsed.reference;
    const argument = /^input\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(property ?? "")?.[1];
    if (!argument || occurrenceIndex !== null) return null;
    const lookup = resolveSourceLexicalPath(namespace, index, path);
    if (lookup.kind !== "resolved") return null;
    const { declaration } = lookup;
    const statement = statements[declaration.statementIndex];
    if (declaration.kind !== "geometry" || !statement || !include(statement, declaration.statementIndex) ||
        namespace.scopeIndex.scopeOfStatement.get(declaration.statementIndex) !== scopeId) return null;
    const metadata = constructionInputMetadata(statement, argument, schemaElementFor(declaration.statementIndex));
    if (metadata.kind !== "number" || !metadata.authored?.source) return null;
    return { declaration, metadata };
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
        effectiveScopeId: scopeId, visibility: { kind: "typed", scopeId }, mutability: "const",
        declaredType: { kind: "number" }, declarationVersionId: id,
        resolutionMode: "preResolvedOnly", catalogOrder: "source"
      });
      initializers.set(id, { bindingId: id, raw: owner.metadata.authored.source, span: owner.metadata.authored.sourceSpan });
    }
  };
  statements.forEach((statement, index) => {
    if (namespace.scopeIndex.scopeOfStatement.get(index) !== scopeId || !include(statement, index)) return;
    if (statement.kind === "element") {
      for (const attr of statement.attrs) {
        if (attr.value.includes(".input.") && constructionInputMetadata(statement, attr.key, schemaElementFor(index)).kind === "number") {
          recognize(attr.value, index);
        }
      }
    }
  });

  const resolver: SourceNamespaceBindingResolver = (source, statementIndex) => {
    if (!source.includes(".input.") || statements[statementIndex]?.kind !== "element") return null;
    const owner = resolve(source, statementIndex);
    if (!owner) return null;
    const id = idFor(owner);
    return bindingSeeds.has(id) ? { kind: "resolved", bindingId: id } : null;
  };
  // The initializer is authored by the producer, but its property use binds
  // to exactly the same private slot as an ordinary geometry consumer.
  const initializerPropertyResolver = ({ statementIndex, node }: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }): AdditionalRecordScalarPropertyResolution | null => {
    if (node.occurrenceIndex) return null;
    const name = `${node.elementName}.${node.property}`;
    const lookup = resolver(name, statementIndex, scopeId);
    if (lookup?.kind !== "resolved") return null;
    return {
      resolution: { kind: "resolvedType", bindingId: lookup.bindingId, type: { kind: "number" } },
      dependency: { name, bindingId: lookup.bindingId, span: node.span }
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
