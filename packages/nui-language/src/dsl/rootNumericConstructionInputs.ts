import type { ScalarExpressionAst } from "../scalars/expressionAst";
import type { AdditionalRecordScalarPropertyResolution, RecordScalarPropertyIssue } from "../scalars/recordScalarLowering";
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
  type InputScope = { frameId: ScopeId | null };
  const inputScopeById = new Map<ScopeId, InputScope | null>([[rootScopeId, { frameId: null }]]);
  const inputScopeFor = (statementIndex: number) => {
    const scopeId = scopeIndex.scopeOfStatement.get(statementIndex);
    if (scopeId === undefined) return null;
    const pending: { id: ScopeId; startsFrame: boolean }[] = [];
    let candidate: ScopeId | null = scopeId;
    let scopeInfo: InputScope | null = null;
    while (candidate !== null) {
      const cached = inputScopeById.get(candidate);
      if (cached !== undefined) {
        scopeInfo = cached;
        break;
      }
      const scope = scopeIndex.scopes.get(candidate);
      if (scope?.kind !== "group" && scope?.kind !== "forGroup") {
        inputScopeById.set(candidate, null);
        break;
      }
      pending.push({ id: candidate, startsFrame: scope.kind === "forGroup" });
      candidate = scope.parentId;
    }
    // A group or loop under a Module/conditional/other special scope may not
    // enter this document-owned lane through an ordinary inner scope.
    for (let index = pending.length - 1; index >= 0; index--) {
      const { id, startsFrame } = pending[index]!;
      if (scopeInfo && startsFrame) scopeInfo = { frameId: id };
      inputScopeById.set(id, scopeInfo);
    }
    return scopeInfo ? { scopeId, frameId: scopeInfo.frameId } : null;
  };
  let requiresFrameExecution = false;
  const bindingSeeds = new Map<string, BindingSeed>();
  const elementByStatement = new Map<number, CadElement | undefined>();
  const schemaElementFor = (index: number) => {
    if (!elementByStatement.has(index)) elementByStatement.set(index, elementForStatement(index));
    return elementByStatement.get(index);
  };
  const initializers = new Map<string, AdditionalScalarInitializer>();
  const resolve = (source: string, index: number) => {
    const use = inputScopeFor(index);
    if (!use) return null;
    const parsed = parseDslSourceReference(source);
    if (parsed.kind !== "valid") return null;
    const { property, occurrenceIndex, path } = parsed.reference;
    const argument = /^input\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(property ?? "")?.[1];
    if (!argument || occurrenceIndex !== null) return null;
    const lookup = resolveSourceLexicalPath(namespace, index, path);
    if (lookup.kind !== "resolved") return null;
    const { declaration } = lookup;
    const statement = statements[declaration.statementIndex];
    const owner = inputScopeFor(declaration.statementIndex);
    if (declaration.kind !== "geometry" || !statement || !owner || owner.frameId !== use.frameId ||
        !include(statement, declaration.statementIndex)) return null;
    const metadata = constructionInputMetadata(statement, argument, schemaElementFor(declaration.statementIndex));
    return { declaration, metadata, ownerScopeId: owner.scopeId, frameId: owner.frameId, argument };
  };
  const idFor = (statementId: string, parameterKey: string) =>
    ROOT_NUMERIC_INPUT_BINDING_PREFIX + JSON.stringify([statementId, parameterKey]);

  const recognize = (expression: string, index: number) => {
    if (!expression.includes(".input.")) return;
    const parsed = tokenizeScalarExpression(expression, { start: 0, end: expression.length });
    for (const token of parsed.tokens) {
      if (token.kind !== "geometryProperty") continue;
      const owner = resolve(expression.slice(token.span.start, token.span.end), index);
      if (owner?.metadata.kind !== "number" || !owner.metadata.authored?.source) continue;
      const id = idFor(owner.declaration.statementId, owner.metadata.parameterKey);
      if (bindingSeeds.has(id)) continue;
      const statementIndex = owner.declaration.statementIndex;
      if (owner.frameId !== null) requiresFrameExecution = true;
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
    if (!inputScopeFor(index) || !include(statement, index)) return;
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

  const ownerAt = (source: string, statementIndex: number) => {
    const statement = statements[statementIndex];
    if (!source.includes(".input.") || (statement?.kind !== "element" && !isScalarConst(statement))) return null;
    return resolve(source, statementIndex);
  };
  const bindingFor = (owner: ReturnType<typeof ownerAt>) => {
    if (owner?.metadata.kind !== "number" || !owner.metadata.authored?.source) return null;
    const id = idFor(owner.declaration.statementId, owner.metadata.parameterKey);
    return bindingSeeds.has(id) ? id : null;
  };
  const resolver: SourceNamespaceBindingResolver = (source, statementIndex) => {
    const bindingId = bindingFor(ownerAt(source, statementIndex));
    return bindingId === null ? null : { kind: "resolved", bindingId };
  };
  type PropertySite = {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  };
  const issueFor = (owner: NonNullable<ReturnType<typeof ownerAt>>, node: PropertySite["node"]): RecordScalarPropertyIssue | null => {
    const { metadata, argument } = owner;
    if (metadata.kind === "geometry" || (metadata.kind === "number" && metadata.authored !== undefined)) return null;
    const code = metadata.kind === "number" ? "construction-input-omitted" : metadata.kind === "unknown"
      ? "construction-input-unknown" : "construction-input-unsupported";
    const target = `${node.elementName}.input.${argument}`;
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
    if (node.occurrenceIndex) return null;
    const owner = ownerAt(`${node.elementName}.${node.property}`, statementIndex);
    return owner ? issueFor(owner, node) : null;
  };
  // The initializer is authored by the producer, but its property use binds
  // to exactly the same private slot as an ordinary geometry consumer.
  const initializerPropertyResolver = ({ statementIndex, node }: PropertySite): AdditionalRecordScalarPropertyResolution | null => {
    if (node.occurrenceIndex) return null;
    const name = `${node.elementName}.${node.property}`;
    const owner = ownerAt(name, statementIndex);
    if (!owner) return null;
    const issue = issueFor(owner, node);
    if (issue) return { resolution: { kind: "resolvedType", bindingId: null, type: null }, issue };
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
  return { bindings, initializers: [...initializers.values()], resolver, initializerPropertyResolver, propertyIssue, requiresFrameExecution };
};
