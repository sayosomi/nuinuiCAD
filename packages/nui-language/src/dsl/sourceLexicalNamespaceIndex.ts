import { DEFAULT_SOURCE_LAYER_ID } from "../model/effectiveOccurrenceLayer";
import { sourceCarryStatementIdFor } from "../scalars/immutableCarryIdentity";
import { buildGeometrySetApplyPlans, type GeometrySetApplySourcePlan } from "./geometrySetApplyPlan";
import { buildGeometrySetSourcePlans, type GeometrySetSourcePlan } from "./geometrySetSelection";
import { encodeIdentityTuple } from "../document/identityTuple";
import { sameDocumentSourceIdentity,type DocumentId,type DocumentSourceIdentity } from "../document/multiDocumentPrimitives";
import { resolveModuleLexicalDeclaration, resolveModuleLexicalPath, moduleExplicitExportTargets } from "./moduleLexicalResolution";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import { isInUnloweredModuleSubtree } from "./dslCompilationGuard";
import { parseDslReferenceToken, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslReferencePath } from "./dslReferenceTokens";
import type { ModuleSemanticAnalysis } from "./moduleSemanticTypes";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import { buildLexicalScopeIndexFromStatements } from "./lexicalScopeIndexAdapter";
import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import { analyzeRecordSemantics, type RecordSemanticAnalysis, type RecordSemanticAnalysisInput } from "./recordSemanticAnalysis";
import { analyzeGeometryArraySemantics, moduleParameterByName, type GeometryArraySemanticAnalysis, type GeometryArraySemanticAnalysisInput } from "./geometryArraySemanticAnalysis";
import { scopeChain, type IncludeStatement, type LexicalScope, type LexicalScopeIndex, type ScopeId } from "../scalars/lexicalScopeIndex";
import { getBuiltinConstantDefinition } from "../scalars/builtinConstants";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, nominalRecordTypeOfDslValueType, scalarTypeOfDslValueType } from "./dslValueTypes";

/** Named declarations that participate in the source-level lexical namespace. */
export type SourceLexicalDeclarationKind =
  | "import"
  | "layer"
  | "style"
  | "moduleDefinition"
  | "moduleInstance"
  | "recordDefinition"
  | "recordValue"
  | "extract"
  | "group"
  | "namespace"
  | "geometrySet"
  | "geometry"
  | "conditionalGroup"
  | "forGroup"
  | "carry"
  | "typedDeclaration"
  | "sewing"
  | "layout"
  | "print"
  | "svg";

export type SourceDeclarationNamespace = "ordinary" | "style" | "layer";

export const sourceNamespaceForKind = (kind: SourceLexicalDeclarationKind): SourceDeclarationNamespace =>
  kind === "style" || kind === "layer" ? kind : "ordinary";

export type SourceLexicalDeclaration = {
  scopeId: ScopeId;
  statementIndex: number;
  statementId: string;
  kind: SourceLexicalDeclarationKind;
  name: string;
  nameSpan: DslSpan | null;
  statement: DslStatement;
};

/** Resolve the individual carry clause, not the physical for statement or
 * a same-spelled sibling. The declaration and its compiler owner must agree. */
export const sourceCarryClauseForDeclaration = (declaration: SourceLexicalDeclaration, ownerStatementId: string | undefined) => {
  const statement = declaration.statement;
  if (!ownerStatementId || declaration.kind !== "carry" || statement.kind !== "element" ||
      statement.type !== "forGroup" || !declaration.nameSpan) return null;
  return statement.forCarries?.find((carry, index) =>
    sourceCarryStatementIdFor(ownerStatementId, index) === declaration.statementId &&
    carry.nameSpan.start === declaration.nameSpan!.start && carry.nameSpan.end === declaration.nameSpan!.end) ?? null;
};

/** Declared value type for the exact authored lexical declaration. Carry
 * clauses are identified by the stable physical owner and ordinal, not by
 * a coincidentally matching spelling. Shared by scope and iteration lowering. */
export const sourceDeclaredValueTypeForDeclaration = (declaration:SourceLexicalDeclaration,ownerStatementId:string|undefined) =>
  declaration.statement.kind==="typedDeclaration"?declaration.statement.valueType:
    sourceCarryClauseForDeclaration(declaration,ownerStatementId)?.valueType??null;

export const sourceDeclarationMatchesPhysicalOwner = (declaration: SourceLexicalDeclaration, ownerStatementId: string | undefined): boolean =>
  !!ownerStatementId && (declaration.kind === "carry"
    ? !!sourceCarryClauseForDeclaration(declaration, ownerStatementId)
    : declaration.statementId === ownerStatementId);

/** Same authored declaration within one current lexical index. Callers
 * crossing document boundaries must also prove qualified document identity. */
export const sameSourceLexicalDeclaration = (left:SourceLexicalDeclaration|null|undefined,right:SourceLexicalDeclaration|null|undefined):boolean =>
  !!left && !!right && left.statementId===right.statementId &&
  left.statementIndex===right.statementIndex && left.scopeId===right.scopeId &&
  left.kind===right.kind;

export type SourceLexicalNamespaceCollision = {
  scopeId: ScopeId;
  name: string;
  declarations: readonly [SourceLexicalDeclaration, SourceLexicalDeclaration];
};

export type SourceLexicalNamespaceIndex = {
  /** Internal phase only. Public nui1 retains the file-root absolute rule until cutover. */
  namespaceTransition?: true;
  /** Internal ordered source selection, prior to materialized occurrence proof. */
  geometrySetPlans?: ReadonlyMap<string, GeometrySetSourcePlan>;
  geometrySetApplyPlans?: ReadonlyMap<string, GeometrySetApplySourcePlan>;
  scopeIndex: LexicalScopeIndex;
  declarationsByScope: ReadonlyMap<ScopeId, readonly SourceLexicalDeclaration[]>;
  declarationsByScopeAndName: ReadonlyMap<ScopeId, ReadonlyMap<string, readonly SourceLexicalDeclaration[]>>;
  allDeclarations: readonly SourceLexicalDeclaration[];
  /** Authored carry slots, distinct from the physical for statement. */
  carryDeclarations: readonly SourceLexicalDeclaration[];
  /** Layer declarations retain the reconciler-owned source identity, including inert Module bodies. */
  layerDeclarations: readonly SourceLexicalDeclaration[];
  /** One source-owned layer identity for every drawable declaration. */
  layerMembershipsByStatementIndex: ReadonlyMap<number, SourceLayerMembership>;
  styleDeclarations: readonly SourceLexicalDeclaration[];
  /** Authored selectors only. Extract-head inheritance does not create occurrences. */
  styleSelectorsByStatementIndex: ReadonlyMap<number, readonly SourceStyleSelector[]>;
  collisions: readonly SourceLexicalNamespaceCollision[];
  diagnostics: readonly DslDiagnostic[];
  /** Source-only nominal record model. Whole record values never enter the scalar catalog/runtime. */
  recordSemanticAnalysis: RecordSemanticAnalysis | null;
  /** Source-only immutable geometry arrays. Whole array values never enter ScalarValue/runtime. */
  geometryArraySemanticAnalysis: GeometryArraySemanticAnalysis | null;
};

/** Keep the unfiltered inventories for diagnostics and declaration identity. */
export const sourceDeclarationsInNamespace = (
  declarations: readonly SourceLexicalDeclaration[],
  namespace: SourceDeclarationNamespace = "ordinary"
): readonly SourceLexicalDeclaration[] => declarations.filter(declaration => sourceNamespaceForKind(declaration.kind) === namespace);

/** Selector errors do not invalidate a current root's import graph; the
 * document compiler still treats them as fatal and owns their finalization. */
export const isSourceStyleSelectorDiagnostic = ({ code }: DslDiagnostic): boolean =>
  code === "undefined-drawing-style" || code === "style-reference-inaccessible" ||
  code === "style-reference-not-style" || code === "style-reference-ambiguous";

export { DEFAULT_SOURCE_LAYER_ID } from "../model/effectiveOccurrenceLayer";

const closedModuleScopeChain = (scopeIndex: LexicalScopeIndex, scopeId: ScopeId, spendWork?: (units: number) => boolean): readonly ScopeId[] => {
  const chain = scopeChain(scopeIndex, scopeId, spendWork);
  if (spendWork && !spendWork(chain.length)) return [];
  const moduleBoundary = chain.findIndex((id) => scopeIndex.scopes.get(id)?.kind === "module");
  return moduleBoundary < 0 ? chain : chain.slice(0, moduleBoundary + 1);
};

/** Accessible single-name Layers, with the same nearest-name and closed Module
 * boundary used by drawable membership. Only Layers shadow Layers. */
export const sourceLayerDeclarationsInScope = (
  index: SourceLexicalNamespaceIndex,
  scopeId: ScopeId
): readonly SourceLexicalDeclaration[] => {
  const seen = new Set<string>();
  const layers: SourceLexicalDeclaration[] = [];
  for (const id of closedModuleScopeChain(index.scopeIndex, scopeId)) {
    for (const [name, inventory] of index.declarationsByScopeAndName.get(id) ?? []) {
      const declarations = sourceDeclarationsInNamespace(inventory, "layer");
      if (declarations.length === 0 || seen.has(name)) continue;
      seen.add(name);
      if (declarations.length !== 1 || name === "default") continue;
      const declaration = declarations[0]!;
      const kind = index.scopeIndex.scopes.get(id)?.kind;
      if (declaration.kind === "layer" && (kind === "root" || kind === "group" || kind === "namespace" || kind === "module" || kind === "example")) layers.push(declaration);
    }
  }
  return layers;
};

type SourceStyleLookup =
  | { kind: "resolved"; declaration: SourceLexicalDeclaration }
  | { kind: "ambiguous" | "notStyle" | "notVisible" };

type DrawingNamespaceLookup =
  | { kind: "resolved"; declaration: SourceLexicalDeclaration }
  | { kind: "ambiguous"; scopeId: ScopeId; declarations: readonly SourceLexicalDeclaration[] }
  | { kind: "notKind"; otherKind: string }
  | { kind: "inaccessible" | "undefined" };

const lookupDrawingNamespace = (
  index: Pick<SourceLexicalNamespaceIndex, "scopeIndex" | "declarationsByScopeAndName">,
  statements: readonly DslStatement[],
  scopes: readonly ScopeId[],
  name: string,
  namespace: "style" | "layer",
  namespaceNames: ReadonlySet<string>
): DrawingNamespaceLookup => {
  let otherKind: string | undefined;
  for (const scopeId of scopes) {
    const inventory = index.declarationsByScopeAndName.get(scopeId)?.get(name) ?? [];
    const candidates = sourceDeclarationsInNamespace(inventory, namespace);
    if (candidates.length > 1) return { kind: "ambiguous", scopeId, declarations: candidates };
    if (candidates.length === 1) return { kind: "resolved", declaration: candidates[0]! };
    const scope = index.scopeIndex.scopes.get(scopeId);
    const owner = scope?.openingStatementIndex == null ? undefined : statements[scope.openingStatementIndex];
    otherKind ??= inventory[0]?.kind ??
      (index.scopeIndex.forGroupIterationSlots.get(scopeId)?.name === name ? "iteration"
        : owner?.kind === "moduleDefinition" && owner.parameters.some(parameter => parameter.name === name)
          ? "parameter" : undefined);
  }
  if (namespaceNames.has(name)) return { kind: "inaccessible" };
  return otherKind ? { kind: "notKind", otherKind } : { kind: "undefined" };
};

const lookupSourceStyle = (
  index: Pick<SourceLexicalNamespaceIndex, "scopeIndex" | "declarationsByScopeAndName">,
  statements: readonly DslStatement[],
  startScope: ScopeId,
  name: string,
  styleNames: ReadonlySet<string>
): SourceStyleLookup => {
  const lookup = lookupDrawingNamespace(index, statements, closedModuleScopeChain(index.scopeIndex, startScope),
    name, "style", styleNames);
  if (lookup.kind === "resolved") return lookup;
  return { kind: lookup.kind === "ambiguous" ? "ambiguous" : lookup.kind === "notKind" ? "notStyle" : "notVisible" };
};

export const resolveSourceStyleDeclaration = (
  index: SourceLexicalNamespaceIndex,
  statements: readonly DslStatement[],
  statementIndex: number,
  name: string
): SourceStyleLookup => {
  const scopeId = index.scopeIndex.scopeOfStatement.get(statementIndex);
  return scopeId ? lookupSourceStyle(index, statements, scopeId, name, new Set(index.styleDeclarations.map(item => item.name)))
    : { kind: "notVisible" };
};

export const sourceStyleDeclarationsInScope = (
  index: SourceLexicalNamespaceIndex, statements: readonly DslStatement[], scopeId: ScopeId
): readonly SourceLexicalDeclaration[] => {
  const names = new Set(index.styleDeclarations.map(declaration => declaration.name));
  return [...names].flatMap(name => {
    const lookup = lookupSourceStyle(index, statements, scopeId, name, names);
    return lookup.kind === "resolved" ? [lookup.declaration] : [];
  });
};

export type SourceStyleSelector = {
  name: string;
  slot: number;
  partIndex: number | null;
  declaration: SourceLexicalDeclaration | null;
  resolution: "resolved" | "unresolved" | "ambiguous";
  span: DslSpan;
  physicalSpan: DslPhysicalSpan | null;
};

/** Runtime identity is always qualified when an exact document owner exists. */
export const sourceStyleIdentity = (statementId: string, documentId?: string): string =>
  `source-style:${encodeIdentityTuple([documentId ?? "", statementId])}`;

export const sourceStyleIdsForStatement = (
  index: SourceLexicalNamespaceIndex | undefined,
  statement: DslStatement,
  statementIndex: number,
  documentId?: string
): string[] | undefined => {
  if (!index || !statement.modifierNames?.length) return undefined;
  const part = statement.kind === "element" ? statement.extractPart : undefined;
  return (index.styleSelectorsByStatementIndex.get(part?.declarationIndex ?? statementIndex) ?? [])
    .filter(selector => selector.partIndex === null || selector.partIndex === part?.partIndex)
    .flatMap(selector => selector.declaration ? [sourceStyleIdentity(selector.declaration.statementId, documentId)] : []);
};

export type SourceLayerMembership = {
  statementIndex: number;
  sourceStatementId: string;
  layerIdentity: string;
  layerName: string;
  /** Whether the author wrote an explicit `in Layer` clause. */
  explicit: boolean;
  referenceSpan: DslSpan | null;
  referencePhysicalSpan: DslPhysicalSpan | null;
};

/** Opaque payload returned by a document/import owner for one external namespace member. */
export type SourceLexicalExternalNamespaceMember = {
  name: string;
  value: unknown;
};

/**
 * Extension point for namespaces whose members are owned outside this source
 * document. The lexical resolver still owns the alias/source-order step; only
 * the member lookup is delegated after an `import` declaration has resolved.
 */
export type SourceLexicalExternalNamespaceResolver = (
  namespace: SourceLexicalDeclaration,
  memberName: string
) => SourceLexicalExternalNamespaceMember | null;

export type SourceLexicalLookup =
  | { kind: "resolved"; declaration: SourceLexicalDeclaration }
  | { kind: "forward"; scopeId: ScopeId; declarations: readonly SourceLexicalDeclaration[] }
  | { kind: "undefined" }
  | { kind: "ambiguous"; scopeId: ScopeId; declarations: readonly SourceLexicalDeclaration[] }
  | {
      kind: "invalidTraversal";
      declaration: SourceLexicalDeclaration;
      segment: string;
      segmentIndex: number;
    };

export type SourceLexicalExternalLookup = {
  kind: "external";
  namespace: SourceLexicalDeclaration;
  member: SourceLexicalExternalNamespaceMember;
};

export type SourceLexicalLookupWithExternal = SourceLexicalLookup | SourceLexicalExternalLookup;

export type SourceLexicalPathResolution = {
  lookup: SourceLexicalLookupWithExternal;
  segments: readonly SourceLexicalDeclaration[];
};

export type BuildSourceLexicalNamespaceOptions = {
  namespaceTransition?: true;
  stagedAuthoredEndpoint?: true;
  recordSemanticAnalysis?: RecordSemanticAnalysis;
  recordTypes?: Pick<RecordSemanticAnalysisInput, "identityForDefinition" | "externalDefinitions" | "resolveExternalDefinition" | "deferImportedTypes">;
  externalNamespaceResolver?: SourceLexicalExternalNamespaceResolver;
  includeStatement?: IncludeStatement;
  scopeIndex?: LexicalScopeIndex;
  resolveGeometryStageSelection?: GeometryArraySemanticAnalysisInput["resolveGeometryStageSelection"];
};

export type ResolveSourceLexicalPathOptions = {
  /** Optional budget shared with the invoking Source query. Exhaustion is a
   * fail-closed lookup; unmetered compiler callers retain the same semantics. */
  spendWork?: (units: number) => boolean;
  externalNamespaceResolver?: SourceLexicalExternalNamespaceResolver;
  /** During the coordinated cutover, an authored lexical path cannot cross generated-member namespaces. */
  authoredRolePath?: true;
  /** Drawing attribute selectors traverse ordinary containers and name a Layer/Style only at the leaf. */
  terminalNamespace?: "layer"|"style";
  /** Admit the explicit root only for a typed whole-geometry operand or an explicit ordinary geometry export. */
  moduleBodyGeometry?: true;
};

const declarationKindOf = (statement: DslStatement): SourceLexicalDeclarationKind | null => {
  if (statement.kind === "import") return "import";
  if (statement.kind === "layerDeclaration") return statement.configuration ? null : "layer";
  if (statement.kind === "modifierDefinition") return "style";
  if (statement.kind === "moduleDefinition") return "moduleDefinition";
  if (statement.kind === "moduleInstance") return "moduleInstance";
  if (statement.kind === "recordDefinition") return "recordDefinition";
  if (statement.kind === "group") return "group";
  if (statement.kind === "namespace") return "namespace";
  if (statement.kind === "geometrySet") return "geometrySet";
  if (statement.kind === "extract") return "extract";
  if (statement.kind === "typedDeclaration") {
    return nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(statement.valueType)) ? "recordValue" : "typedDeclaration";
  }
  if (statement.kind === "sewing") return statement.name ? "sewing" : null;
  if (statement.kind === "layout") return "layout";
  if (statement.kind === "print") return "print";
  if (statement.kind === "svg") return "svg";
  if (statement.kind === "element") {
    if (statement.type === "conditionalGroup") return "conditionalGroup";
    if (statement.type === "forGroup") return "forGroup";
    if (isGeometryDeclarationCategory(statement.category)) return "geometry";
  }
  return null;
};

const isModuleKind = (kind: SourceLexicalDeclarationKind) =>
  kind === "moduleDefinition" || kind === "moduleInstance";

const isRecordKind = (kind: SourceLexicalDeclarationKind) =>
  kind === "recordDefinition" || kind === "recordValue";

const isExistingCadNamespaceKind = (kind: SourceLexicalDeclarationKind) =>
  kind === "extract" || kind === "group" || kind === "geometry" || kind === "conditionalGroup" || kind === "forGroup";

const isDirectModuleExport = (
  statements: readonly DslStatement[],
  declaration: SourceLexicalDeclaration
) => {
  const statement = declaration.statement;
  const isExported = statement.kind === "moduleDefinition"
    ? statement.exported && statement.enclosing === undefined
    : statement.kind === "typedDeclaration"
      ? statement.exported && scalarTypeOfDslValueType(statement.valueType) !== null
        || statement.exported && isDslGeometryValueType(statement.valueType)
        || statement.exported && isDslArrayValueType(statement.valueType)
      : statement.kind === "element"
        ? statement.exported && isGeometryDeclarationCategory(statement.category)
        : false;
  if (statement.kind === "moduleDefinition") return isExported;
  if (!isExported) return false;
  const ownerIndex = statement.enclosing?.statementIndex;
  return ownerIndex !== undefined && statements[ownerIndex]?.kind === "moduleDefinition";
};

/** The source containers whose direct members belong to the ordinary CAD
 * namespace. Module definitions && instances deliberately do not appear
 * here: module bodies && export namespaces have their own closed-scope &&
 * materialization owners. */
export const sourceNamespaceScopeIdForDeclaration = (
  declaration: SourceLexicalDeclaration
): ScopeId | null => {
  if (declaration.kind === "extract") return `extract:${declaration.statementId}`;
  if (declaration.kind === "group" || declaration.kind === "namespace") return `${declaration.kind}:${declaration.statementId}`;
  if (declaration.kind === "forGroup") return `for:${declaration.statementId}`;
  if (declaration.kind === "conditionalGroup") return `if:${declaration.statementId}:then`;
  return null;
};

export const sourceNamespaceScopeIdsForDeclaration = (
  index: SourceLexicalNamespaceIndex,
  declaration: SourceLexicalDeclaration
): readonly ScopeId[] => {
  if (declaration.kind === "conditionalGroup") {
    const thenId = `if:${declaration.statementId}:then`;
    const elseId = `if:${declaration.statementId}:else`;
    return [thenId, elseId].filter((scopeId) => index.scopeIndex.scopes.has(scopeId));
  }
  const single = sourceNamespaceScopeIdForDeclaration(declaration);
  return single ? [single] : [];
};

/**
 * Build a source-only namespace index from parser-owned enclosing metadata.
 * This observes module bodies but does not lower || evaluate them. The caller
 * must provide reconciler-owned identities for every scope opener && named
 * declaration that is included in the index. Import aliases are indexed when
 * their multi-document caller supplies an import-statement identity; legacy
 * single-document callers that do not own those identities remain unchanged.
 */
export const buildSourceLexicalNamespaceIndex = (
  statements: readonly DslStatement[],
  stableStatementIdByIndex: ReadonlyMap<number, string>,
  options: BuildSourceLexicalNamespaceOptions = {}
): SourceLexicalNamespaceIndex => {
  options = {...options,namespaceTransition:true};
  const includeStatement = options.includeStatement ?? (() => true);
  const scopeIndex = options.scopeIndex ?? buildLexicalScopeIndexFromStatements(statements, stableStatementIdByIndex, includeStatement);
  const declarationsByScope = new Map<ScopeId, SourceLexicalDeclaration[]>();
  const declarationsByScopeAndName = new Map<ScopeId, Map<string, SourceLexicalDeclaration[]>>();
  const allDeclarations: SourceLexicalDeclaration[] = [];
  const diagnostics: DslDiagnostic[] = [];

  // A generated drawable's `.loop` namespace identifies each enclosing
  // statement-for binder by authored name. Reject ambiguity at the inner
  // declaration, including unused binders, without changing ordinary
  // lexical shadowing or value-producing for expressions.
  for (const slot of scopeIndex.forGroupIterationSlots.values()) {
    if (!slot.name || !slot.nameSpan) continue;
    for (const ancestorId of scopeChain(scopeIndex, slot.scopeId).slice(1)) {
      if (scopeIndex.scopes.get(ancestorId)?.kind === "module") break;
      const enclosing = scopeIndex.forGroupIterationSlots.get(ancestorId);
      if (enclosing?.name !== slot.name || !enclosing.nameSpan) continue;
      const statement = statements[slot.statementIndex];
      const outer = statements[enclosing.statementIndex];
      if (statement?.kind !== "element" || outer?.kind !== "element") break;
      const span = statement.attrs.find(attr => attr.key === "variable")?.physicalSpan;
      const outerSpan = outer.attrs.find(attr => attr.key === "variable")?.physicalSpan;
      diagnostics.push({
        severity: "error", code: "nested-iteration-binder-duplicate",
        presentation: { key: "diagnostic.nested-iteration-binder-duplicate", parameters: { name: slot.name } },
        message: `入れ子の for でループ変数「${slot.name}」を重複して宣言できません。`,
        line: statement.line, column: slot.nameSpan.start + 1,
        statementIndex: slot.statementIndex, logicalSpan: slot.nameSpan,
        sourceRevision: statement.sourceRevision, exactSpanOnly: true,
        ...(span ? { physicalSpan: span } : {}),
        ...(outerSpan ? { relatedInformation: [{ message: "外側の for のループ変数", physicalSpan: outerSpan, presentation: { key: "diagnostic.nested-iteration-binder-outer" } }] } : {})
      });
      break;
    }
  }

  statements.forEach((statement, statementIndex) => {
    if (!includeStatement(statement, statementIndex)) return;
    const kind = declarationKindOf(statement);
    const scopeId = scopeIndex.scopeOfStatement.get(statementIndex);
    if (!scopeId) return;
    const hasCarryDeclarations = statement.kind === "element" && statement.type === "forGroup" && Boolean(statement.forCarries?.length);
    if (!kind || (!statement.name && !hasCarryDeclarations)) return;
    const statementId = stableStatementIdByIndex.get(statementIndex);
    if (statementId === undefined && kind !== "import") {
      throw new Error(`sourceLexicalNamespaceIndex: no stable statement id supplied for statement index ${statementIndex}`);
    }
    const addDeclaration = (
      declarationKind: SourceLexicalDeclarationKind,
      name: string,
      nameSpan: DslSpan | null,
      declarationScopeId = scopeId,
      declarationStatementId = statementId ?? `import:${statementIndex}`
    ) => {
      if (getBuiltinConstantDefinition(name)) {
        const physicalSpan = nameSpan === statement.nameSpan ? statement.namePhysicalSpan : null;
        diagnostics.push({
          severity: "error",
          line: statement.line,
          column: (nameSpan?.start ?? statement.keywordSpan.start) + 1,
          code: "reserved-builtin-constant-name",
          message: `組み込み定数「${name}」は宣言名に使えません。`,
          presentation: { key: "diagnostic.reserved-builtin-constant-name", parameters: { name } },
          exactSpanOnly: true,
          statementIndex,
          ...(nameSpan ? { logicalSpan: nameSpan } : {}),
          ...(physicalSpan ? { physicalSpan } : {})
        });
        return;
      }
      const declaration: SourceLexicalDeclaration = {
        scopeId: declarationScopeId,
        statementIndex,
        statementId: declarationStatementId,
        kind: declarationKind,
        name,
        nameSpan,
        statement
      };
      const scopeDeclarations = declarationsByScope.get(declarationScopeId);
      if (scopeDeclarations) scopeDeclarations.push(declaration);
      else declarationsByScope.set(declarationScopeId, [declaration]);
      const names = declarationsByScopeAndName.get(declarationScopeId);
      if (names) {
        const sameName = names.get(name);
        if (sameName) sameName.push(declaration);
        else names.set(name, [declaration]);
      } else {
        declarationsByScopeAndName.set(declarationScopeId, new Map([[name, [declaration]]]));
      }
      allDeclarations.push(declaration);
    };
    if (kind && statement.name) addDeclaration(kind, statement.name, statement.nameSpan);
    if (statement.kind === "element" && statement.type === "forGroup" && statement.forCarries?.length) {
      statement.forCarries.forEach((carry, carryIndex) => {
        addDeclaration("carry", carry.name, carry.nameSpan, scopeId, sourceCarryStatementIdFor(statementId!, carryIndex));
      });
    }
  });

  const collisions: SourceLexicalNamespaceCollision[] = [];
  const isSourceOnlyDeclaration = (declaration: SourceLexicalDeclaration) =>
    isInUnloweredModuleSubtree(statements, declaration.statementIndex);
  for (const [scopeId, names] of declarationsByScopeAndName) {
    const scopePath = closedModuleScopeChain(scopeIndex, scopeId);
    const isStaticModuleGroup = scopePath.length > 1 &&
      scopeIndex.scopes.get(scopePath.at(-1)!)?.kind === "module" &&
      scopePath.slice(0, -1).every(id => scopeIndex.scopes.get(id)?.kind === "namespace");
    for (const [name, declarations] of names) {
      const firstDiagnostic = diagnostics.length;
      const firstCollision = collisions.length;
      const ordinaryGeometryDiagnostics = isStaticModuleGroup ? new Set<DslDiagnostic>() : undefined;
      const prior: SourceLexicalDeclaration[] = [];
      for (const declaration of declarations) {
        const conflicting = prior.find(
          (candidate) => sourceNamespaceForKind(candidate.kind) === sourceNamespaceForKind(declaration.kind) && (
            candidate.kind !== declaration.kind ||
            candidate.kind === "sewing" ||
            (candidate.kind === "import" && declaration.kind === "import") ||
            isModuleKind(candidate.kind) ||
            isModuleKind(declaration.kind) ||
            isRecordKind(candidate.kind) ||
            isRecordKind(declaration.kind) ||
            (candidate.kind === "layer" && declaration.kind === "layer") ||
            (candidate.kind === "style" && declaration.kind === "style") ||
            candidate.kind === "extract" || declaration.kind === "extract" ||
            candidate.kind === "namespace" || declaration.kind === "namespace" ||
            candidate.kind === "geometrySet" || declaration.kind === "geometrySet" ||
            (isSourceOnlyDeclaration(candidate) && isSourceOnlyDeclaration(declaration))
          )
        );
        if (!conflicting) {
          prior.push(declaration);
          continue;
        }
        collisions.push({ scopeId, name, declarations: [conflicting, declaration] });
        // The parser already owns duplicate CAD-element diagnostics for the
        // group/geometry namespace. Keep the collision record for consumers,
        // but leave that diagnostic to the existing owner so the two systems
        // do not report the same problem twice.
        if (
          isExistingCadNamespaceKind(conflicting.kind) &&
          isExistingCadNamespaceKind(declaration.kind) &&
          !isSourceOnlyDeclaration(conflicting) &&
          !isSourceOnlyDeclaration(declaration)
        ) {
          prior.push(declaration);
          continue;
        }
        const nameSpan = declaration.nameSpan;
        const duplicateLayerDeclaration = conflicting.kind === "layer" && declaration.kind === "layer";
        const duplicateStyle = conflicting.kind === "style" && declaration.kind === "style";
        const code = duplicateLayerDeclaration ? "layer-duplicate-declaration"
          : duplicateStyle ? "style-duplicate-name" : "source-namespace-collision";
        const relatedInformation =
          isDirectModuleExport(statements, conflicting) &&
          isDirectModuleExport(statements, declaration) &&
          conflicting.statement.enclosing?.statementIndex === declaration.statement.enclosing?.statementIndex &&
          conflicting.statement.namePhysicalSpan
            ? [{
                message: "First export with this name",
                physicalSpan: conflicting.statement.namePhysicalSpan,
                presentation: { key: "diagnostic.related.first-export" }
              }]
            : undefined;
        const collisionDiagnostic: DslDiagnostic = {
          severity: "error",
          line: declaration.statement.line,
          column: (nameSpan?.start ?? declaration.statement.keywordSpan.start) + 1,
          message: duplicateLayerDeclaration
            ? `同じ lexical scope に layer「${name}」が重複しています (行 ${conflicting.statement.line} と ${declaration.statement.line})。`
            : duplicateStyle ? `style 名「${name}」が重複しています（行 ${conflicting.statement.line} と重複）。`
            : `同じlexical scopeで名前「${name}」が衝突しています: ${conflicting.kind}(行 ${conflicting.statement.line}) と ${declaration.kind}。`,
          code,
          presentation: {
            key: `diagnostic.${code}`,
            parameters: {
              name,
              firstKind: conflicting.kind,
              secondKind: declaration.kind,
              firstLine: conflicting.statement.line,
              ...(duplicateStyle ? { previousLine: conflicting.statement.line } : {})
            }
          },
          ...(declaration.statement.namePhysicalSpan
            ? { physicalSpan: declaration.statement.namePhysicalSpan }
            : { physicalSpan: declaration.statement.physicalSpan }),
          ...(relatedInformation ? { relatedInformation } : {})
        };
        diagnostics.push(collisionDiagnostic);
        if (conflicting.kind === "geometry" && declaration.kind === "geometry") {
          ordinaryGeometryDiagnostics?.add(collisionDiagnostic);
        }
        prior.push(declaration);
      }
      if (!isStaticModuleGroup || collisions.length === firstCollision) continue;
      const bucketCollisions = collisions.slice(firstCollision);
      const ordinaryCollisions = bucketCollisions.filter(({ declarations: [left] }) =>
        sourceNamespaceForKind(left.kind) === "ordinary");
      if (ordinaryCollisions.length === 0 ||
          ordinaryCollisions.some(({ declarations: [left, right] }) => left.kind !== "geometry" || right.kind !== "geometry")) continue;
      const participants = new Set(ordinaryCollisions.flatMap(collision => collision.declarations));
      const ids = new Set<string>();
      const spans = new Set<string>();
      const geometry = [...participants].flatMap(declaration => {
        const { statement, statementId, nameSpan } = declaration;
        const physicalSpan = statement.namePhysicalSpan;
        const segment = physicalSpan?.segments[0];
        if (statement.kind !== "element" || statement.extractPart || !nameSpan || !physicalSpan || !segment ||
            physicalSpan.segments.length !== 1 || segment.to - segment.from !== nameSpan.end - nameSpan.start ||
            segment.to - segment.from !== name.length || ids.has(statementId)) return [];
        const key = `${segment.from}:${segment.to}`;
        if (spans.has(key)) return [];
        ids.add(statementId);
        spans.add(key);
        return [{ declaration, nameSpan, physicalSpan, start: segment.from }];
      }).sort((left, right) => left.start - right.start);
      if (geometry.length !== participants.size ||
          geometry.some(item => item.physicalSpan.sourceRevision !== geometry[0]?.physicalSpan.sourceRevision)) continue;

      // Leave the canonical collision records and non-ordinary diagnostics
      // intact. Replace only this bucket's exact ordinary presentation.
      const retained = diagnostics.slice(firstDiagnostic).filter(item => !ordinaryGeometryDiagnostics?.has(item));
      const symmetric: DslDiagnostic[] = geometry.map(({ declaration, nameSpan, physicalSpan }) => {
        const peers = geometry.filter(item => item.declaration !== declaration);
        const firstLine = peers[0]!.declaration.statement.line;
        return {
          severity: "error",
          line: declaration.statement.line,
          column: nameSpan.start + 1,
          message: `同じlexical scopeで名前「${name}」が衝突しています: geometry(行 ${firstLine}) と geometry。`,
          code: "source-namespace-collision",
          physicalSpan,
          exactSpanOnly: true,
          presentation: {
            key: "diagnostic.source-namespace-collision",
            parameters: { name, firstKind: "geometry", secondKind: "geometry", firstLine }
          },
          relatedInformation: peers.map(peer => ({
            message: "Conflicting geometry declaration",
            physicalSpan: peer.physicalSpan,
            presentation: { key: "diagnostic.related.conflicting-geometry" }
          }))
        };
      });
      diagnostics.splice(firstDiagnostic, diagnostics.length - firstDiagnostic, ...retained, ...symmetric);
    }
  }

  const layerDeclarations = allDeclarations.filter((declaration) => declaration.kind === "layer");
  const layerNames = new Set(layerDeclarations.map(declaration => declaration.name));
  const layerMembershipsByStatementIndex = new Map<number, SourceLayerMembership>();
  const layerDiagnostics: DslDiagnostic[] = [];
  const addLayerDiagnostic = (
    statement: DslStatement,
    statementIndex: number,
    message: string,
    code: string,
    span: DslSpan | null,
    physicalSpan: DslPhysicalSpan | null
  ) => {
    layerDiagnostics.push({
      severity: "error",
      line: statement.line,
      column: (span?.start ?? statement.keywordSpan.start) + 1,
      message,
      code,
      presentation: { key: `diagnostic.${code}` },
      sourceRevision: statement.sourceRevision,
      ...(physicalSpan ? { physicalSpan, navigationTarget: { kind: "sourceSpan", physicalSpan } as const } : {}),
      ...(span ? { logicalSpan: span } : {}),
      statementIndex,
      exactSpanOnly: true
    });
  };

  for (const declaration of layerDeclarations) {
    const scopeKind = scopeIndex.scopes.get(declaration.scopeId)?.kind;
    if (declaration.name === "default") {
      addLayerDiagnostic(
        declaration.statement,
        declaration.statementIndex,
        "`default` は組み込みレイヤー名のため、宣言できません。",
        "layer-default-name-reserved",
        declaration.nameSpan,
        declaration.statement.namePhysicalSpan ?? null
      );
    }
    if (scopeKind !== "root" && scopeKind !== "module" && scopeKind !== "group" && scopeKind !== "namespace" && scopeKind !== "example") {
      addLayerDiagnostic(
        declaration.statement,
        declaration.statementIndex,
        "layer 宣言は文書ルート、module body、group body、または example body にだけ置けます。",
        "layer-declaration-invalid-scope",
        declaration.nameSpan,
        declaration.statement.namePhysicalSpan ?? null
      );
    }
  }

  let hasDefaultConfiguration = false;
  statements.forEach((statement, statementIndex) => {
    if (!includeStatement(statement, statementIndex) || statement.kind !== "layerDeclaration" ||
        statement.configuration?.kind !== "default" || !statement.attrs.length) return;
    if (scopeIndex.scopeOfStatement.get(statementIndex) !== scopeIndex.rootScopeId) {
      addLayerDiagnostic(statement, statementIndex, "default の表示設定は文書ルートにだけ置けます。",
        "layer-default-visibility-invalid-scope", statement.nameSpan, statement.namePhysicalSpan ?? null);
      return;
    }
    if (hasDefaultConfiguration) {
      addLayerDiagnostic(statement, statementIndex, "default の表示設定が重複しています。",
        "layer-visibility-duplicate", statement.nameSpan, statement.namePhysicalSpan ?? null);
    }
    hasDefaultConfiguration = true;
  });

  statements.forEach((statement, statementIndex) => {
    if (!includeStatement(statement, statementIndex)) return;
    const isGroupAssignment = statement.kind === "group";
    const isInstanceAssignment = statement.kind === "moduleInstance";
    const isDrawableMembership = statement.kind === "element" && isGeometryDeclarationCategory(statement.category);
    const isExplicitConstAssignment = statement.kind === "typedDeclaration" &&
      statement.layerReference !== undefined && isDslGeometryValueType(statement.valueType);
    if (!isGroupAssignment && !isInstanceAssignment && !isDrawableMembership && !isExplicitConstAssignment) return;
    const sourceStatementId = stableStatementIdByIndex.get(statementIndex);
    if (sourceStatementId === undefined) {
      throw new Error(`sourceLexicalNamespaceIndex: no stable statement id supplied for Layer assignment statement index ${statementIndex}`);
    }
    if (statement.layerReference === undefined) {
      // Unannotated containers are inheritance boundaries with no assignment.
      // Unlike a drawable, they must not synthesize an explicit/default row.
      if (isGroupAssignment || isInstanceAssignment) return;
      layerMembershipsByStatementIndex.set(statementIndex, {
        statementIndex,
        sourceStatementId,
        layerIdentity: DEFAULT_SOURCE_LAYER_ID,
        layerName: "default",
        explicit: false,
        referenceSpan: null,
        referencePhysicalSpan: null
      });
      return;
    }
    const referenceSpan = statement.layerReferenceSpan ?? null;
    const referencePhysicalSpan = statement.layerReferencePhysicalSpan ?? null;
    if (statement.layerReference === "default") {
      layerMembershipsByStatementIndex.set(statementIndex, {
        statementIndex,
        sourceStatementId,
        layerIdentity: DEFAULT_SOURCE_LAYER_ID,
        layerName: "default",
        explicit: true,
        referenceSpan,
        referencePhysicalSpan
      });
      return;
    }

    const startScope = scopeIndex.scopeOfStatement.get(statementIndex);
    if (!startScope) return;
    const lookup = lookupDrawingNamespace(
      { scopeIndex, declarationsByScopeAndName }, statements, closedModuleScopeChain(scopeIndex, startScope),
      statement.layerReference, "layer", layerNames
    );
    if (lookup.kind !== "resolved") {
      const [code, detail] = lookup.kind === "ambiguous"
        ? ["layer-membership-ambiguous", `レイヤー参照「${statement.layerReference}」は同じ lexical scope に複数宣言があります。`]
        : lookup.kind === "notKind"
          ? ["layer-membership-not-layer", `「${statement.layerReference}」はレイヤーではありません (${lookup.otherKind})。`]
          : lookup.kind === "inaccessible"
            ? ["layer-membership-inaccessible", `レイヤー参照「${statement.layerReference}」は現在の lexical scope から参照できません。`]
            : ["layer-membership-undefined", `未定義のレイヤー参照です:「${statement.layerReference}」。`];
      addLayerDiagnostic(statement, statementIndex, detail, code, referenceSpan, referencePhysicalSpan);
      return;
    }
    const resolved = lookup.declaration;
    // Keep the declaration identity itself. Names are used only for source
    // presentation; repeated Module instances therefore share this identity.
    layerMembershipsByStatementIndex.set(statementIndex, {
      statementIndex,
      sourceStatementId,
      layerIdentity: resolved.statementId,
      layerName: resolved.name,
      explicit: true,
      referenceSpan,
      referencePhysicalSpan
    });
  });

  const styleDeclarations = allDeclarations.filter(declaration => declaration.kind === "style");
  const styleNames = new Set(styleDeclarations.map(declaration => declaration.name));
  const styleSelectorsByStatementIndex = new Map<number, readonly SourceStyleSelector[]>();
  statements.forEach((statement, statementIndex) => {
    if (!includeStatement(statement, statementIndex)) return;
    const startScope = scopeIndex.scopeOfStatement.get(statementIndex);
    if (!startScope) return;
    if (statement.kind === "element" && statement.extractPart) return;
    const selectors: SourceStyleSelector[] = [];
    const resolveSelectors = (
      names: readonly string[],
      spans: readonly DslSpan[],
      physicalSpans: readonly (DslPhysicalSpan | null)[],
      partIndex: number | null
    ) => names.forEach((name, slot) => {
      const span = spans[slot];
      if (!span) return;
      const physicalSpan = physicalSpans[slot] ?? null;
      const lookup = lookupSourceStyle({ scopeIndex, declarationsByScopeAndName }, statements, startScope, name, styleNames);
      const declaration = lookup.kind === "resolved" ? lookup.declaration : null;
      const resolution = declaration ? "resolved" : lookup.kind === "ambiguous" ? "ambiguous" : "unresolved";
      selectors.push({ name, slot, partIndex, declaration, resolution, span, physicalSpan });
      if (declaration) return;
      const [code, message] = lookup.kind === "ambiguous"
        ? ["style-reference-ambiguous", `style 参照「${name}」の同名宣言が複数あります。`]
        : lookup.kind === "notStyle"
          ? ["style-reference-not-style", `「${name}」は style ではありません。`]
          : styleNames.has(name)
            ? ["style-reference-inaccessible", `style「${name}」は現在の lexical scope から参照できません。`]
            : ["undefined-drawing-style", `未定義の style です: ${name}`];
      diagnostics.push({
        severity: "error", line: statement.line, column: span.start + 1, code, message,
        presentation: { key: `diagnostic.${code}`, parameters: { name } },
        sourceRevision: statement.sourceRevision, statementIndex, logicalSpan: span, exactSpanOnly: true,
        ...(physicalSpan ? { physicalSpan, navigationTarget: { kind: "sourceSpan", physicalSpan } as const } : {})
      });
    });
    resolveSelectors(statement.modifierNames ?? [], statement.modifierNameSpans ?? [], statement.modifierNamePhysicalSpans ?? [], null);
    if (statement.kind === "extract") {
      statement.parts.forEach((part, partIndex) =>
        resolveSelectors(part.modifierNames, part.modifierNameSpans, part.modifierNamePhysicalSpans ?? [], partIndex)
      );
    }
    if (selectors.length) styleSelectorsByStatementIndex.set(statementIndex, selectors);
  });

  const baseIndex: SourceLexicalNamespaceIndex = {
    ...(options.namespaceTransition ? { namespaceTransition: options.namespaceTransition } : {}),
    scopeIndex,
    declarationsByScope,
    declarationsByScopeAndName,
    allDeclarations,
    carryDeclarations: allDeclarations.filter(declaration=>declaration.kind==="carry"),
    layerDeclarations,
    layerMembershipsByStatementIndex,
    styleDeclarations,
    styleSelectorsByStatementIndex,
    collisions,
    diagnostics: [...diagnostics, ...layerDiagnostics],
    recordSemanticAnalysis: null,
    geometryArraySemanticAnalysis: null
  };
  const recordTypeParameterOverlays = statements.flatMap((statement, statementIndex) => statement.kind === "moduleDefinition"
    ? [{ bodyScopeId: `module:${stableStatementIdByIndex.get(statementIndex)}`, value: statement,
        parameters: statement.parameters.map((parameter, index) => ({ index, name: parameter.name, value: parameter })) }]
    : []);
  const resolveRecordPath = (
    statementIndex: number, path: DslReferencePath, pathOptions: ResolveSourceLexicalPathOptions = options
  ): SourceLexicalLookupWithExternal => {
    if (path.segments.length < 2 || path.absolute) return resolveSourceLexicalPath(baseIndex, statementIndex, path, pathOptions);
    const first = resolveModuleLexicalDeclaration({ sourceNamespace: baseIndex, stableStatementIdByIndex,
      parameterOverlays: recordTypeParameterOverlays }, statementIndex, path.segments[0]!);
    if (first.kind === "parameter" || first.kind === "iteration") return { kind: "undefined" };
    return first.kind === "resolved"
      ? resolveSourceLexicalPathFromDeclaration(baseIndex, first.declaration, path.segments.slice(1), pathOptions) : first;
  };
  const recordSemanticAnalysis = options.recordSemanticAnalysis ?? analyzeRecordSemantics({
    statements,
    stableStatementIdByIndex,
    ...options.recordTypes,
    stagedAuthoredEndpoint: options.stagedAuthoredEndpoint,
    resolveDeclaration: (statementIndex, name) => resolveRecordPath(statementIndex, parseDslReferenceToken(name)),
    resolveIterationRecordSource: (statementIndex, name) => {
      const path = parseDslReferenceToken(name);
      if (path.absolute || path.segments.length !== 1) return null;
      const slot = resolveModuleLexicalDeclaration({
        sourceNamespace: baseIndex, stableStatementIdByIndex, parameterOverlays: recordTypeParameterOverlays
      }, statementIndex, path.segments[0]!);
      if (slot.kind !== "iteration") return null;
      const notRecord = { kind: "notRecord" as const };
      const loop = statements[slot.statementIndex];
      const parsed = loop?.kind === "element" && loop.forSource ? parseDslSourceReference(loop.forSource) : null;
      if (parsed?.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return notRecord;
      const sourcePath = parsed.reference.path;
      const sourceSlot = !sourcePath.absolute && sourcePath.segments.length === 1
        ? resolveModuleLexicalDeclaration({
            sourceNamespace: baseIndex, stableStatementIdByIndex, parameterOverlays: recordTypeParameterOverlays
          }, slot.statementIndex, sourcePath.segments[0]!)
        : null;
      if (sourceSlot?.kind === "parameter") {
        const parameter = sourceSlot.parameter.value;
        const type = parameter.valueType;
        const ownerIndex = statements.indexOf(sourceSlot.definition.value);
        if (ownerIndex < 0 || !parameter.typeSpan || !isDslArrayValueType(type) ||
            !nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(type.elementType))) return notRecord;
        return { kind: "record", statementId: slot.statementId, sourceStatementIndex: ownerIndex,
          sourceTypeSpan: parameter.typeSpan, valueType: type.elementType };
      }
      if (sourceSlot?.kind === "iteration") return notRecord;
      const resolved = resolveRecordPath(slot.statementIndex, sourcePath);
      if (resolved.kind !== "resolved" || resolved.declaration.statement.kind !== "typedDeclaration") return notRecord;
      const type = resolved.declaration.statement.valueType;
      if (!isDslArrayValueType(type) || !nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(type.elementType))) return notRecord;
      return { kind: "record", statementId: slot.statementId, sourceStatementIndex: resolved.declaration.statementIndex,
        sourceTypeSpan: resolved.declaration.statement.payloadSpans.type, valueType: type.elementType };
    },
    resolveAuthoredInstanceStatementIndex: (statementIndex, receiver) => {
      const lookup = resolveModuleLexicalPath({
        sourceNamespace: baseIndex, stableStatementIdByIndex, parameterOverlays: recordTypeParameterOverlays
      }, statementIndex, parseDslReferenceToken(receiver));
      return lookup.kind === "resolved" && lookup.declaration.kind === "moduleInstance"
        ? lookup.declaration.statementIndex : null;
    }
  });
  const explicitExportsByDefinition = new Map<number, ReturnType<typeof moduleExplicitExportTargets>>();
  const geometryArraySemanticAnalysis = analyzeGeometryArraySemantics({
    stagedAuthoredEndpoint: options.stagedAuthoredEndpoint,
    statements,
    stableStatementIdByIndex,
    resolvePath: (statementIndex, path) => resolveRecordPath(statementIndex, path,
      { ...options, authoredRolePath: options.stagedAuthoredEndpoint }),
    explicitModuleExport: (definitionIndex, name) => {
      if (!explicitExportsByDefinition.has(definitionIndex)) {
        const definitionId = stableStatementIdByIndex.get(definitionIndex);
        if (!definitionId) return undefined;
        explicitExportsByDefinition.set(definitionIndex, moduleExplicitExportTargets({
          sourceNamespace: baseIndex, stableStatementIdByIndex, parameterOverlays: recordTypeParameterOverlays
        }, statements, definitionIndex, definitionId));
      }
      const table = explicitExportsByDefinition.get(definitionIndex);
      const slot = table?.get(name);
      return table ? slot && slot.target.kind !== "layer" ? slot.target.statementIndex : null : undefined;
    },
    resolveGeneratedPart: (head, member) => resolveSourceGeneratedPart(baseIndex, head, member),
    resolveExternalRecordDefinition: options.recordTypes?.resolveExternalDefinition,
    deferImportedTypes: options.recordTypes?.deferImportedTypes,
    resolveGeometryStageSelection: options.resolveGeometryStageSelection,
    recordSemanticAnalysis
  });

  const geometrySetPlans = options.namespaceTransition && allDeclarations.some(declaration=>declaration.kind==="geometrySet")
    ? buildGeometrySetSourcePlans(statements, stableStatementIdByIndex, baseIndex) : undefined;
  const selectionDiagnostics: DslDiagnostic[] = [];
  for (const plan of geometrySetPlans?.values() ?? []) {
    const statement=statements[plan.groupStatementIndex];
    if(statement?.kind!=="geometrySet")continue;
    for(const issue of plan.issues){
      const selector=statement.selectors[issue.selectorIndex];
      if(!selector)continue;
      const messages: Record<typeof issue.reason,string> = {
        undefined:"参照先が見つかりません。", ambiguous:"参照先を一意に決められません。",
        wrongKind:"Group集合には描画図形・Module実体・別Group、または namespace::* を指定してください。",
        invalidTraversal:"名前空間の参照経路が不正です。",cycle:"Group集合の循環参照があります。",
        missingIdentity:"Group集合の正規宣言を照合できません。",invalidDependency:"参照先のGroup集合が不正です。"
      };
      selectionDiagnostics.push({severity:"error",line:statement.line,column:selector.span.start+1,
        code:"geometry-set-"+issue.reason,message:messages[issue.reason],
        statementIndex:plan.groupStatementIndex,logicalSpan:selector.span,
        ...(selector.physicalSpan?{physicalSpan:selector.physicalSpan}:{}),exactSpanOnly:true
      });
    }
  }
  const applyAnalysis=options.namespaceTransition&&statements.some(statement=>statement.kind==="geometrySetApply")
    ? buildGeometrySetApplyPlans(statements,stableStatementIdByIndex,{...baseIndex,geometrySetPlans}) : undefined;
  const namespace: SourceLexicalNamespaceIndex = {
    ...baseIndex,
    diagnostics: [...diagnostics, ...layerDiagnostics, ...recordSemanticAnalysis.diagnostics, ...geometryArraySemanticAnalysis.diagnostics, ...selectionDiagnostics,...applyAnalysis?.diagnostics??[]],
    ...(applyAnalysis?{geometrySetApplyPlans:applyAnalysis.plans}:{}),
    ...(geometrySetPlans ? { geometrySetPlans } : {}),
    recordSemanticAnalysis,
    geometryArraySemanticAnalysis
  };
  // A collection iteration's declared element type belongs to the authored
  // lexical slot, even when it has no executed members. The saved graph and
  // the document compiler must consume the same typed scope.
  const collectionSourceDiagnostics: DslDiagnostic[] = [];
  const iterationSlots = new Map(namespace.scopeIndex.forGroupIterationSlots);
  for (const [scopeId, slot] of iterationSlots) {
    const statement = statements[slot.statementIndex];
    if (statement?.kind !== "element" || statement.type !== "forGroup") continue;
    if (statement.forSource === undefined) continue;
    const parsedSource = parseDslSourceReference(statement.forSource);
    if (parsedSource.kind !== "valid") {
      if (!/^range\s*\(/.test(statement.forSource.trim())) {
        collectionSourceDiagnostics.push({
          severity: "error",
          line: statement.line,
          column: (statement.forSourceSpan ?? statement.keywordSpan).start + 1,
          code: "invalid-for-source-reference",
          message: "statement-for の collection source は通常の参照で指定してください。",
          logicalSpan: statement.forSourceSpan ?? statement.keywordSpan,
          statementIndex: slot.statementIndex
        });
      }
      continue;
    }
    const sourcePath = parsedSource.reference.path;
    const lookup = resolveSourceLexicalPath(namespace, slot.statementIndex, sourcePath);
    const moduleParameter = lookup.kind === "undefined" && !sourcePath.absolute && sourcePath.segments.length === 1
      ? moduleParameterByName(statements, stableStatementIdByIndex, slot.statementIndex, sourcePath.segments[0]!)
      : null;
    if (lookup.kind !== "resolved" && !moduleParameter) continue;
    const declaredValueType = lookup.kind === "resolved"
      ? sourceDeclaredValueTypeForDeclaration(lookup.declaration,stableStatementIdByIndex.get(lookup.declaration.statementIndex))
      : null;
    const collectionSemantic = lookup.kind === "resolved"
      ? namespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(lookup.declaration.statementId) ??
        namespace.geometryArraySemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId)
      : undefined;
    const parameterValueType = moduleParameter
      ? namespace.geometryArraySemanticAnalysis?.genericModuleParametersBySlot.get(
          `${moduleParameter.definitionStatementId}:${moduleParameter.parameterIndex}`
        )?.valueType ?? moduleParameter.parameter.valueType
      : null;
    // The exact collection declaration/parameter owns nominal identity.
    // Parsed type spelling alone cannot identify a Record leaf across scopes.
    const recordValueType=lookup.kind==="resolved"
      ?namespace.recordSemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId)?.declaredValueType
      :moduleParameter?namespace.recordSemanticAnalysis?.moduleParameters.find(candidate=>
        candidate.definitionStatementId===moduleParameter.definitionStatementId&&candidate.parameterIndex===moduleParameter.parameterIndex)?.valueType:undefined;
    const semanticType=collectionSemantic?.declaredValueType;
    const valueType = isDslArrayValueType(semanticType)&&nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(semanticType.elementType))
      ?semanticType:recordValueType ?? declaredValueType ?? collectionSemantic?.declaredValueType ?? parameterValueType;
    if (valueType && isDslArrayValueType(valueType)) {
      iterationSlots.set(scopeId, { ...slot, valueType: valueType.elementType });
    } else if (/^range\s*\(/.test(statement.forSource.trim())) {
      iterationSlots.set(scopeId, { ...slot, valueType: { kind: "number" } });
    }
  }
  return {
    ...namespace,
    diagnostics: [...namespace.diagnostics, ...collectionSourceDiagnostics],
    scopeIndex: { ...namespace.scopeIndex, forGroupIterationSlots: iterationSlots }
  };
};

/** Short name for callers that already know this is a lexical namespace. */
export const buildLexicalNamespaceIndex = buildSourceLexicalNamespaceIndex;

/**
 * Resolve one source declaration using the shared lexical scope tree. The
 * nearest lexical scope owns the name regardless of source position.
 */
export const resolveSourceLexicalDeclaration = (
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  name: string,
  spendWork?: ResolveSourceLexicalPathOptions["spendWork"]
): SourceLexicalLookup => {
  const startScope = index.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!startScope) return { kind: "undefined" };
  for (const scopeId of scopeChain(index.scopeIndex, startScope, spendWork)) {
    const bucket = index.declarationsByScopeAndName.get(scopeId)?.get(name) ?? [];
    if (spendWork && !spendWork(1 + bucket.length)) return { kind: "undefined" };
    const declarations = sourceDeclarationsInNamespace(bucket);
    if (declarations.length === 0) continue;
    if (declarations.length === 1) return { kind: "resolved", declaration: declarations[0] };
    return { kind: "ambiguous", scopeId, declarations };
  }
  return { kind: "undefined" };
};

/** Continue a source-level qualified path from a declaration that has already
 * been resolved by a caller-specific first-segment lookup. The traversal
 * itself remains owned by this source namespace index so module overlays &&
 * ordinary document references cannot drift apart. */
export const resolveSourceLexicalPathFromDeclaration = (
  index: SourceLexicalNamespaceIndex,
  declaration: SourceLexicalDeclaration,
  remainingSegments: readonly string[],
  options: ResolveSourceLexicalPathOptions = {}
): SourceLexicalLookupWithExternal => {
  if (declaration.kind === "import" && remainingSegments.length > 0) {
    const memberName = remainingSegments[0]!;
    const member = options.externalNamespaceResolver?.(declaration, memberName) ?? null;
    if (!member) return { kind: "undefined" };
    if (remainingSegments.length > 1) {
      return {
        kind: "invalidTraversal",
        declaration,
        segment: remainingSegments[1]!,
        segmentIndex: 2
      };
    }
    return { kind: "external", namespace: declaration, member };
  }

  let current = declaration;
  for (const [remainingIndex, segment] of remainingSegments.entries()) {
    const segmentIndex = remainingIndex + 1;
    if (options.spendWork && !options.spendWork(1)) return { kind: "undefined" };
    const scopeIds = options.authoredRolePath && current.kind === "extract"
      ? []
      : sourceNamespaceScopeIdsForDeclaration(index, current);
    if (scopeIds.length === 0) {
      return { kind: "invalidTraversal", declaration: current, segment, segmentIndex };
    }
    const declarations: SourceLexicalDeclaration[] = [];
    for (const scopeId of scopeIds) {
      const bucket = index.declarationsByScopeAndName.get(scopeId)?.get(segment) ?? [];
      if (options.spendWork && !options.spendWork(1 + bucket.length)) return { kind: "undefined" };
      for (const candidate of sourceDeclarationsInNamespace(bucket,
        remainingIndex === remainingSegments.length - 1 ? options.terminalNamespace : undefined)) declarations.push(candidate);
    }
    if (declarations.length === 1) {
      current = declarations[0];
      continue;
    }
    if (declarations.length > 1) return { kind: "ambiguous", scopeId: scopeIds[0], declarations };
    return { kind: "undefined" };
  }

  return { kind: "resolved", declaration: current };
};

/** Resolve a named generated part from its exact authored head. This is a
 * member lookup, not a lexical namespace traversal or a model-id guess. */
export const resolveSourceGeneratedPart = (
  index: SourceLexicalNamespaceIndex,
  head: SourceLexicalDeclaration,
  memberName: string
): SourceLexicalLookup => {
  if (head.kind !== "extract" || head.statement.kind !== "extract") {
    return { kind: "invalidTraversal", declaration: head, segment: memberName, segmentIndex: 1 };
  }
  const declarationKind = head.statement.declaration;
  const scopeId = sourceNamespaceScopeIdForDeclaration(head)!;
  const candidates = (index.declarationsByScopeAndName.get(scopeId)?.get(memberName) ?? []).filter(candidate => {
    const part = candidate.statement.kind === "element" ? candidate.statement.extractPart : undefined;
    return part?.declarationIndex === head.statementIndex && part.declaration === declarationKind;
  });
  if (candidates.length === 1) return { kind: "resolved", declaration: candidates[0]! };
  if (candidates.length > 1) return { kind: "ambiguous", scopeId, declarations: candidates };
  return { kind: "undefined" };
};

/** The explicit root follows the closed definition chain. New geometry
 * operands use its static Group scopes; the original point reader also
 * admitted control-flow sites inside that same defining Module. */
export const sourceModuleBodyGeometryScope = (
  index: SourceLexicalNamespaceIndex, statementIndex: number, spendWork?: (units: number) => boolean
) => {
  const start = index.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!start) return null;
  const scopes = closedModuleScopeChain(index.scopeIndex, start, spendWork);
  const scopeId = scopes.at(-1);
  if (!scopeId || index.scopeIndex.scopes.get(scopeId)?.kind !== "module") return null;
  const staticUse = scopes.slice(0, -1).every(scope => index.scopeIndex.scopes.get(scope)?.kind === "namespace");
  return { scopeId, staticUse };
};

/** Resolve a source-level qualified path using the same lexical visibility
 * rule as a simple name. The first segment is resolved through the nearest
 * visible scope; every later segment is a direct member of the container
 * resolved by the preceding segment. Import aliases use this same first-step
 * lexical rule and delegate only their public member lookup through the
 * optional external namespace resolver. */
/** Named lexical path from an exact scope to its proved ancestor. No
 * runtime container lookup, and no fixed number of intermediate scopes. */
export const sourceNamedScopePath = (
  statements: readonly DslStatement[], namespace: SourceLexicalNamespaceIndex,
  scopeId: ScopeId | undefined, boundary = namespace.scopeIndex.rootScopeId, includeNamedExtract = true,
  anonymousPresentationControls = false
): string[] | null => {
  const names: string[] = [];
  const index = namespace.scopeIndex;
  while (scopeId !== boundary) {
    const scope = scopeId === undefined ? undefined : index.scopes.get(scopeId);
    const pureNamespace = namespace.namespaceTransition && scope?.kind === "namespace";
    if (anonymousPresentationControls && scope && scope.parentId !== null &&
        (scope.kind === "then" || scope.kind === "else" || scope.kind === "forGroup")) {
      scopeId = scope.parentId;
      continue;
    }
    if ((!pureNamespace && scope?.kind !== "group" && (!includeNamedExtract || scope?.kind !== "extract")) ||
        !scope || scope.openingStatementIndex === null || scope.parentId === null) return null;
    const opener = statements[scope.openingStatementIndex];
    if ((opener?.kind !== "group" && opener?.kind !== "extract" && !(pureNamespace && opener?.kind === "namespace")) || !opener?.name) return null;
    names.push(opener.name);
    scopeId = scope.parentId;
  }
  return names.reverse();
};

/** Presentation-only scope chain. Anonymous branches and loops do not introduce
 * names; generated instances need a separately proven runtime ordinal. Legal
 * Source reference paths continue to use the strict static owner helpers. */
export const sourcePresentationNamedScopePath = (
  statements: readonly DslStatement[], namespace: SourceLexicalNamespaceIndex, statementIndex: number
): { names: readonly string[]; generated: boolean } | null => {
  const start = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!start) return null;
  let generated = false;
  for (const id of scopeChain(namespace.scopeIndex, start)) {
    const scope = namespace.scopeIndex.scopes.get(id);
    if (!scope) return null;
    if (scope.kind === "forGroup") generated = true;
    if (scope.kind === "root" || scope.kind === "module" || scope.kind === "example") {
      const names = sourceNamedScopePath(statements, namespace, start, id, true, true);
      return names ? {names, generated} : null;
    }
  }
  return null;
};

/** Exact static lexical owner for source operations. Named namespace depth
 * is arbitrary; dynamic branch/iteration/layout/part scopes are deliberately
 * not interchangeable with static ownership. The consumer applies its own
 * operation safety policy to the returned owner, never a runtime parent ID. */
export const staticSourceOwnerForScope = (
  index: Pick<SourceLexicalNamespaceIndex, "scopeIndex" | "namespaceTransition">,
  start: ScopeId | undefined, spendWork?: (units: number) => boolean
): { boundary: LexicalScope; scopes: readonly LexicalScope[] } | null => {
  if (!start) return null;
  const scopes: LexicalScope[] = [];
  for (const id of scopeChain(index.scopeIndex, start, spendWork)) {
    const scope = index.scopeIndex.scopes.get(id);
    if (!scope) return null;
    if (scope.kind === "root" || scope.kind === "module" || scope.kind === "example") return { boundary: scope, scopes };
    if (scope.kind !== "group" && !(index.namespaceTransition && scope.kind === "namespace")) return null;
    scopes.push(scope);
  }
  return null;
};

export const staticSourceOwnerForStatement = (
  index: SourceLexicalNamespaceIndex, statementIndex: number, spendWork?: (units: number) => boolean
): { boundary: LexicalScope; scopes: readonly LexicalScope[] } | null =>
  staticSourceOwnerForScope(index, index.scopeIndex.scopeOfStatement.get(statementIndex), spendWork);

/** Prove a declaration's spelling at the tail of its own static Example.
 * This source-only fact is shared by ordinary and Module-member operations;
 * no runtime container or fixed depth participates. */
export const staticExampleTailDeclarationPath = (
  namespace: SourceLexicalNamespaceIndex, statements: readonly DslStatement[], statementIndex:number
) => {
  if(!namespace.namespaceTransition)return null;
  const statement=statements[statementIndex];
  if(!statement?.name)return null;
  const owner=staticSourceOwnerForStatement(namespace,statementIndex);
  const example=owner?.boundary;
  const {scopeOfStatement,rootScopeId}=namespace.scopeIndex;
  if(example?.kind!=="example"||example.parentId!==rootScopeId||example.openingStatementIndex==null||
      example.exitStatementIndex<=statementIndex||scopeOfStatement.get(example.exitStatementIndex)!==example.id)return null;
  const names=sourceNamedScopePath(statements,namespace,scopeOfStatement.get(statementIndex),example.id,false);
  if(!names)return null;
  const path={absolute:false,segments:[...names,statement.name]};
  const proof=resolveSourceLexicalPath(namespace,example.exitStatementIndex,path,{authoredRolePath:true});
  if(proof.kind!=="resolved"||proof.declaration.statementIndex!==statementIndex)return null;
  return {example,path,declaration:proof.declaration,namedScopeIndex:owner?.scopes[0]?.openingStatementIndex??null};
};

/** Absolute lookup's lexical root, not a runtime instance or container. */
export const sourceAbsoluteRootScope = (
  index: Pick<SourceLexicalNamespaceIndex, "scopeIndex" | "namespaceTransition">,
  statementIndex: number,
  spendWork?: (units: number) => boolean
): ScopeId | null => {
  const start = index.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!start) return null;
  const chain = scopeChain(index.scopeIndex, start, spendWork);
  if (!chain.length) return null;
  return chain.find(id => index.scopeIndex.scopes.get(id)?.kind === "module") ?? index.scopeIndex.rootScopeId;
};

export function resolveSourceLexicalPath(
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  path: DslReferencePath
): SourceLexicalLookup;
export function resolveSourceLexicalPath(
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  path: DslReferencePath,
  options: ResolveSourceLexicalPathOptions
): SourceLexicalLookupWithExternal;
export function resolveSourceLexicalPath(
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  path: DslReferencePath,
  options: ResolveSourceLexicalPathOptions = {}
): SourceLexicalLookupWithExternal {
  if (path.moduleBody) return { kind: "undefined" };
  if (path.segments.length === 0) return { kind: "undefined" };
  if (path.segments.length === 1 && options.terminalNamespace) {
    const start = index.scopeIndex.scopeOfStatement.get(statementIndex);
    const absoluteRoot = path.absolute ? sourceAbsoluteRootScope(index, statementIndex, options.spendWork) : null;
    const scopes = path.absolute ? absoluteRoot ? [absoluteRoot] : [] : start
      ? closedModuleScopeChain(index.scopeIndex, start, options.spendWork) : [];
    for (const scopeId of scopes) {
      const bucket = index.declarationsByScopeAndName.get(scopeId)?.get(path.segments[0]!) ?? [];
      if (options.spendWork && !options.spendWork(1 + bucket.length)) return { kind: "undefined" };
      const declarations = sourceDeclarationsInNamespace(bucket, options.terminalNamespace);
      if (declarations.length === 1) return { kind: "resolved", declaration: declarations[0]! };
      if (declarations.length > 1) return { kind: "ambiguous", scopeId, declarations };
    }
    return { kind: "undefined" };
  }
  if (path.segments.length === 1 && !path.absolute) {
    return resolveSourceLexicalDeclaration(index, statementIndex, path.segments[0], options.spendWork);
  }

  const startScope = index.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!startScope) return { kind: "undefined" };
  const rootScope = path.absolute ? sourceAbsoluteRootScope(index, statementIndex, options.spendWork) : null;
  if (path.absolute && !rootScope) return { kind: "undefined" };
  const first = path.absolute
    ? (() => {
        const bucket = index.declarationsByScopeAndName.get(rootScope!)?.get(path.segments[0]) ?? [];
        if (options.spendWork && !options.spendWork(1 + bucket.length)) return { kind: "undefined" as const };
        const declarations = sourceDeclarationsInNamespace(bucket);
        if (declarations.length === 1) return { kind: "resolved" as const, declaration: declarations[0] };
        if (declarations.length > 1) return { kind: "ambiguous" as const, scopeId: rootScope!, declarations };
        return { kind: "undefined" as const };
      })()
    : resolveSourceLexicalDeclaration(index, statementIndex, path.segments[0], options.spendWork);
  if (first.kind !== "resolved") return first;
  if (options.spendWork && !options.spendWork(path.segments.length - 1)) return { kind: "undefined" };
  return resolveSourceLexicalPathFromDeclaration(
    index,
    first.declaration,
    path.segments.slice(1),
    options
  );
}

/** Canonical source identity for an authored ordinary geometry receiver.
 * A named member is resolved only from a proven generated-part owner. */
export const resolveAuthoredSourceGeometryDeclaration = (
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  path: DslReferencePath,
  member?: string
): SourceLexicalDeclaration | null => {
  const receiver = resolveSourceLexicalPath(index, statementIndex, path, { authoredRolePath: true });
  if (receiver.kind !== "resolved") return null;
  const selected = member === undefined ? receiver : resolveSourceGeneratedPart(index, receiver.declaration, member);
  return selected.kind === "resolved" && selected.declaration.kind === "geometry" ? selected.declaration : null;
};

/**
 * Returns the same lookup as resolveSourceLexicalPath together with the
 * resolved declaration for every source-owned path segment. External members
 * keep their import declaration as the source-owned segment; the catalog
 * payload itself remains owned by the multi-document layer.
 */
export const resolveSourceLexicalPathSegments = (
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  path: DslReferencePath,
  options: ResolveSourceLexicalPathOptions = {}
): SourceLexicalPathResolution => {
  const lookup = resolveSourceLexicalPath(index, statementIndex, path, options);
  if (lookup.kind === "external") return { lookup, segments: [lookup.namespace] };
  if (lookup.kind !== "resolved") return { lookup, segments: [] };
  // A keyword prefix has no source declaration or occurrence.
  if (path.moduleBody) return { lookup, segments: [lookup.declaration] };
  const segments: SourceLexicalDeclaration[] = [];
  for (let segmentIndex = 0; segmentIndex < path.segments.length; segmentIndex += 1) {
    if (options.spendWork && !options.spendWork(segmentIndex + 1)) return { lookup: { kind: "undefined" }, segments: [] };
    const prefix = resolveSourceLexicalPath(index, statementIndex, {
      ...path,
      segments: path.segments.slice(0, segmentIndex + 1)
    }, segmentIndex === path.segments.length - 1 ? options : { ...options, terminalNamespace: undefined });
    if (prefix.kind === "external") {
      segments.push(prefix.namespace);
      break;
    }
    if (prefix.kind !== "resolved") {
      // An exhausted prefix must not leave the earlier full lookup looking
      // usable under a metered contract.
      return { lookup: options.spendWork ? prefix : lookup, segments: [] };
    }
    segments.push(prefix.declaration);
  }
  return { lookup, segments };
};


/** Both compiler and Source identity use the same segment proof. Inspect the
 * full inventory only after the terminal Layer lookup fails. */
export const resolveSourceOutputLayerPath = (
  index: SourceLexicalNamespaceIndex,
  statements: readonly DslStatement[],
  statementIndex: number,
  path: DslReferencePath
): SourceLexicalPathResolution & { layerFailure?: "inaccessible" | "notLayer" } => {
  const resolution = resolveSourceLexicalPathSegments(index, statementIndex, path, { terminalNamespace: "layer" });
  if (resolution.lookup.kind !== "undefined") return resolution;
  const name = path.segments.at(-1);
  if (!name) return resolution;
  const startScope = index.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!startScope) return resolution;
  const root = path.absolute ? sourceAbsoluteRootScope(index, statementIndex) : null;
  const scopes = path.segments.length === 1
    ? path.absolute ? root ? [root] : [] : closedModuleScopeChain(index.scopeIndex, startScope)
    : (() => {
        const parent = resolveSourceLexicalPath(index, statementIndex, {
          ...path, segments: path.segments.slice(0, -1)
        });
        return parent.kind === "resolved" ? sourceNamespaceScopeIdsForDeclaration(index, parent.declaration) : [];
      })();
  if (scopes.length === 0) return resolution;
  const lookup = lookupDrawingNamespace(index, statements, scopes, name, "layer",
    new Set(index.layerDeclarations.map(declaration => declaration.name)));
  return lookup.kind === "inaccessible" ? { ...resolution, layerFailure: "inaccessible" }
    : lookup.kind === "notKind" ? { ...resolution, layerFailure: "notLayer" } : resolution;
};

/** Resolve the authored receiver and its callee in the same Module scope.
 * The caller still has to prove the selected public slot and backing. */
export const resolveSourcePublicModuleMemberReceiver = (
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  receiverPath: DslReferencePath,
  analysis: ModuleSemanticAnalysis,
  runtime?: ModuleRuntimeContext,
  readOnlyRoot?: {documentId:DocumentId;sourceIdentity:DocumentSourceIdentity;statementIds:ReadonlyMap<number,string>}
) => {
  const receiver = resolveSourceLexicalPathSegments(index, statementIndex, receiverPath, { authoredRolePath: true });
  if (receiver.lookup.kind !== "resolved" || receiver.lookup.declaration.kind !== "moduleInstance" ||
      receiver.segments.length !== receiverPath.segments.length ||
      receiver.segments.slice(0, -1).some(segment => segment.kind !== "group" && !(index.namespaceTransition && segment.kind === "namespace"))) return null;
  const receiverDecl = receiver.lookup.declaration;
  const moduleScope = (scopeId: ScopeId | undefined) => scopeId &&
    [...scopeChain(index.scopeIndex, scopeId)].find(scope => index.scopeIndex.scopes.get(scope)?.kind === "module");
  const useModule = moduleScope(index.scopeIndex.scopeOfStatement.get(statementIndex));
  if (useModule !== moduleScope(receiverDecl.scopeId)) return null;
  const instance = analysis.instancesByStatementId.get(receiverDecl.statementId);
  if (!instance?.callee || instance.statementIndex !== receiverDecl.statementIndex || instance.calleeResolution !== "resolved") return null;
  const definingDocumentId = instance.callee.definitionIdentity?.documentId ?? instance.callee.definitionDocumentId;
  // A saved callee's local identity is not authority in this document.
  if (!runtime && (instance.authoredCalleeImport ||
      (definingDocumentId !== undefined && definingDocumentId !== instance.documentId))) return null;
  const definition = runtime
    ? runtime.definitionFor(instance.callee.definitionIdentity)
    : analysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
  if (!definition) return null;
  const documentId = runtime ? definition.identity?.documentId : undefined;
  const owner = runtime && documentId ? runtime.documentFor(documentId) : undefined;
  if (runtime && (!owner || !documentId)) return null;
  // A verified authored-only operation may inspect one exact current-root
  // declaration even when a different authoring hole prevents evaluation.
  // It never authorizes a saved callee or changes runtime/edit validity.
  if(runtime&&!runtime.valid){
    if(!readOnlyRoot||!owner||documentId!==runtime.rootDocumentId||readOnlyRoot.documentId!==documentId||
       instance.identity?.documentId!==documentId||instance.authoredCalleeImport||
       owner.source.kind!=="root-current"||owner.sourceIdentity.kind!=="root-current"||
       runtime.analysis.graph!==runtime.graph||owner.moduleSemanticAnalysis!==analysis||
       owner.statementIdByStatementIndex!==readOnlyRoot.statementIds||
       !sameDocumentSourceIdentity(owner.sourceIdentity,readOnlyRoot.sourceIdentity))return null;
  }
  return { receiver, instance, definition, owner, documentId };
};

export const resolveSourceStylePaletteReceiver = resolveSourcePublicModuleMemberReceiver;

export const resolveSourcePublicStringConst = (
  index: SourceLexicalNamespaceIndex,
  scope: NonNullable<ReturnType<typeof resolveSourcePublicModuleMemberReceiver>>,
  memberName: string
) => {
  const { definition, owner } = scope;
  const slots = definition.sourceExportEntries?.filter(slot => slot.name === memberName && !slot.layerKeywordSpan) ?? [];
  if (slots.length !== 1) return null;
  const slot = slots[0]!;
  const exported = definition.exports.find(entry =>
    entry.name === memberName && entry.sourceSlot?.entryIndex === slot.entryIndex && entry.exportedStatementId === slot.targetStatementId);
  if (exported?.kind !== "scalar" || exported.declaredType.kind !== "string") return null;
  const namespace = owner?.sourceLexicalNamespace ?? index;
  const targetScope = namespace.scopeIndex.scopeOfStatement.get(slot.targetStatementIndex);
  const targetName = slot.targetSegments.at(-1)?.name;
  const backing = targetScope && targetName
    ? namespace.declarationsByScopeAndName.get(targetScope)?.get(targetName)?.find(declaration =>
      declaration.statementId === slot.targetStatementId && declaration.statementIndex === slot.targetStatementIndex)
    : undefined;
  if (backing?.statement.kind !== "typedDeclaration" || backing.statement.bindingKind !== "const" ||
      backing.statement.valueType?.kind !== "string") return null;
  return { ...scope, slot, backing };
};

export const resolveSourcePublicStyleColorConst = resolveSourcePublicStringConst;

export const sourcePublicLayerSelectionIdentity = (
  instancePath: readonly string[], documentId: string | undefined, layerStatementId: string
): string => "public-layer:" + JSON.stringify([instancePath, documentId ?? null, layerStatementId]);

/** A public selector uses ordinary lexical traversal for its receiver and the
 * same exact source export table as the defining Module's language queries. */
export const resolveSourcePublicLayer = (
  index: SourceLexicalNamespaceIndex,
  statementIndex: number,
  receiverPath: DslReferencePath,
  memberName: string,
  analysis: ModuleSemanticAnalysis,
  runtime?: ModuleRuntimeContext
) => {
  const scope = resolveSourcePublicModuleMemberReceiver(index, statementIndex, receiverPath, analysis, runtime);
  if (!scope) return null;
  const { receiver, instance, definition, documentId, owner } = scope;
  const slots = definition.sourceExportEntries?.filter(entry => entry.name === memberName && entry.layerKeywordSpan !== undefined) ?? [];
  if (slots.length !== 1) return null;
  const slot = slots[0]!;
  const definingNamespace = owner?.sourceLexicalNamespace ?? index;
  const layerScope = definingNamespace.scopeIndex.scopeOfStatement.get(slot.targetStatementIndex);
  const layerName = slot.targetSegments.at(-1)?.name;
  const declaration = layerScope && layerName
    ? definingNamespace.declarationsByScopeAndName.get(layerScope)?.get(layerName)?.find(layer =>
      layer.kind === "layer" && layer.statementId === slot.targetStatementId && layer.statementIndex === slot.targetStatementIndex
    )
    : undefined;
  if (!declaration || declaration.statement.kind !== "layerDeclaration") return null;
  return {
    receiver, instance, definition, declaration, slot, documentId,
    instancePath: runtime ? runtime.runtimePathForInstance([], instance) : [instance.statementId]
  };
};

/** Shortest exact ordinary lexical path to an existing declaration. No
 * runtime value or displayed name may substitute for the authored ID. */
export const lexicalReferencePathToDeclaration = (
  namespace: SourceLexicalNamespaceIndex,
  useIndex: number,
  statementId: string,
  options: ResolveSourceLexicalPathOptions = {}
) => {
  const declaration = namespace.allDeclarations.find((item) => item.statementId === statementId);
  if (!declaration) return null;
  const segments = [declaration.name];
  const resolves = (absolute: boolean) => {
    const lookup = resolveSourceLexicalPath(namespace, useIndex, { absolute, segments }, options);
    return lookup.kind === "resolved" && lookup.declaration.statementId === statementId;
  };
  const absoluteRoot = sourceAbsoluteRootScope(namespace, useIndex);
  let scopeId: string | null = declaration.scopeId;
  while (scopeId !== null) {
    if (resolves(false)) return { path: { absolute: false, segments }, declaration };
    if (scopeId === absoluteRoot && resolves(true)) return { path: { absolute: true, segments }, declaration };
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (!scope || (scope.kind !== "group" && scope.kind !== "namespace" && scope.kind !== "extract")) break;
    const owner = namespace.allDeclarations.find((item) => sourceNamespaceScopeIdForDeclaration(item) === scopeId);
    if (!owner) break;
    segments.unshift(owner.name);
    scopeId = scope.parentId;
  }
  return null;
};
