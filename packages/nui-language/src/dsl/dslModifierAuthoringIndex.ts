import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslSpan } from "./dslTypes";
import type { ModifierAuthoringTokenKind } from "./dslModifierAuthoring";

export type ModifierAuthoringRange = { from: number; to: number };
export type ModifierAuthoringDefinition = { name: string; range: ModifierAuthoringRange; statementIndex: number; declarationId: string };
export type ModifierAuthoringReference = {
  name: string;
  range: ModifierAuthoringRange;
  statementIndex: number;
  resolution: "resolved" | "unresolved" | "ambiguous";
  declarationId: string | null;
};
export type ModifierAuthoringPropertyToken = { kind: ModifierAuthoringTokenKind; range: ModifierAuthoringRange };
export type ModifierAuthoringProperty = {
  key: string;
  keyRange: ModifierAuthoringRange;
  valueRange: ModifierAuthoringRange;
  tokens: readonly ModifierAuthoringPropertyToken[];
  statementIndex: number;
};
export type ModifierAuthoringIndex = {
  definitions: readonly ModifierAuthoringDefinition[];
  references: readonly ModifierAuthoringReference[];
  properties: readonly ModifierAuthoringProperty[];
};

const physicalRange = (compiled: CompiledDslDocument, statementIndex: number, span: DslSpan): ModifierAuthoringRange | null => {
  const statement = compiled.statements[statementIndex];
  if (!statement) return null;
  const physical = exactPhysicalSpan(compiled.spans, statement, span);
  return physical?.segments.length === 1 ? physical.segments[0] ?? null : null;
};

/** Exact-current, source-only style semantics. It has no runtime identities or host state. */
export const createModifierAuthoringIndex = (compiled: CompiledDslDocument): ModifierAuthoringIndex => {
  const namespace = compiled.sourceLexicalNamespace;
  const definitions = (namespace?.styleDeclarations ?? []).flatMap(declaration => {
    if (!declaration.nameSpan) return [];
    const range = physicalRange(compiled, declaration.statementIndex, declaration.nameSpan);
    return range ? [{ name: declaration.name, range, statementIndex: declaration.statementIndex, declarationId: declaration.statementId }] : [];
  });
  const references = [...(namespace?.styleSelectorsByStatementIndex ?? [])].flatMap(([statementIndex, selectors]) =>
    selectors.flatMap(selector => {
      const range = physicalRange(compiled, statementIndex, selector.span);
      return range ? [{
        name: selector.name, range, statementIndex, resolution: selector.resolution,
        declarationId: selector.declaration?.statementId ?? null
      }] : [];
    })
  );
  const properties = compiled.statements.flatMap((statement, statementIndex) => {
    if (statement.kind !== "modifierProperty") return [];
    const keyRange = physicalRange(compiled, statementIndex, statement.property.keySpan);
    const valueRange = physicalRange(compiled, statementIndex, statement.property.valueSpan);
    if (!keyRange || !valueRange) return [];
    const tokens = (statement.property.authoringTokens ?? []).flatMap((token) => {
      const range = physicalRange(compiled, statementIndex, token.span);
      return range ? [{ kind: token.kind, range }] : [];
    });
    return [{ key: statement.property.key, keyRange, valueRange, tokens, statementIndex }];
  });
  return { definitions, references, properties };
};
