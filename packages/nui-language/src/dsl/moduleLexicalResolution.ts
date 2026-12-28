import type { StatementIdentity } from "../document/statementIdentity";
import { scopeChain, type ScopeId } from "../scalars/lexicalScopeIndex";
import {
  resolveSourceLexicalPath,
  resolveSourceLexicalPathFromDeclaration,
  sourceDeclarationsInNamespace,
  type SourceLexicalDeclaration,
  type SourceLexicalLookup,
  type SourceLexicalNamespaceIndex
} from "./sourceLexicalNamespaceIndex";
import type { ConditionalPointExportReceipt } from "./moduleSemanticTypes";
import type { DslModuleExportEntry, DslStatement } from "./dslTypes";
import { moduleExportNameKey } from "./dslExportParser";
import type { DslReferencePath } from "./dslReferenceTokens";
import type { DslNonArrayValueType } from "./dslValueTypes";

/** The synthetic bindings which module semantic analysis overlays on the real
 * source namespace. The value is deliberately generic so completion &&
 * semantic analysis cannot grow two subtly different lookup algorithms. */
export type ModuleLexicalParameterOverlay<T, D = unknown> = {
  bodyScopeId: ScopeId;
  value: D;
  parameters: readonly { index: number; name: string; value: T }[];
};

export type ModuleLexicalLookup<T, D = unknown> =
  | { kind: "parameter"; definition: ModuleLexicalParameterOverlay<T, D>; parameter: { index: number; name: string; value: T } }
  | { kind: "iteration"; statementId: StatementIdentity; statementIndex: number; name: string; valueType?: DslNonArrayValueType }
  | SourceLexicalLookup;

export type ModuleLexicalPathLookup<T, D = unknown> =
  | ModuleLexicalLookup<T, D>
  | {
      kind: "invalidOverlayTraversal";
      overlay: "parameter" | "iteration";
      name: string;
      segment: string;
      segmentIndex: number;
    };

export type ModuleLexicalResolutionInput<T, D = unknown> = {
  sourceNamespace: SourceLexicalNamespaceIndex;
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity>;
  parameterOverlays?: readonly ModuleLexicalParameterOverlay<T, D>[];
};

export type ModuleLexicalResolutionPosition = {
  /** An existing lexical scope from the last-good namespace. */
  scopeId?: ScopeId;
  /** Source-order position; may be one past the last compiled statement. */
  sourceOrderIndex?: number;
};

const statementIdAt = (ids: ReadonlyMap<number, StatementIdentity>, index: number): StatementIdentity => {
  const id = ids.get(index);
  if (id === undefined) throw new Error(`moduleLexicalResolution: no stable statement identity for index ${index}`);
  return id;
};

/** Resolves one name with the module parameter/iteration overlays applied.
 * This is the sole declarative nearest-scope lookup used by module semantic
 * analysis and module completion. */
export const resolveModuleLexicalDeclaration = <T, D = unknown>(
  input: ModuleLexicalResolutionInput<T, D>,
  statementIndex: number,
  name: string,
  position: ModuleLexicalResolutionPosition = {}
): ModuleLexicalLookup<T, D> => {
  const startScope = position.scopeId ?? input.sourceNamespace.scopeIndex.scopeOfStatement.get(statementIndex);
  if (!startScope) return { kind: "undefined" };
  for (const scopeId of scopeChain(input.sourceNamespace.scopeIndex, startScope)) {
    const declarations = sourceDeclarationsInNamespace(input.sourceNamespace.declarationsByScopeAndName.get(scopeId)?.get(name) ?? []);
    if (declarations.length === 1) return { kind: "resolved", declaration: declarations[0] };
    if (declarations.length > 1) return { kind: "ambiguous", scopeId, declarations };
    const iteration = input.sourceNamespace.scopeIndex.forGroupIterationSlots.get(scopeId);
    if (iteration?.name === name) {
      return {
        kind: "iteration",
        statementId: statementIdAt(input.stableStatementIdByIndex, iteration.statementIndex),
        statementIndex: iteration.statementIndex,
        name,
        ...(iteration.valueType ? { valueType: iteration.valueType } : {})
      };
    }
    const overlay = input.parameterOverlays?.find((candidate) => candidate.bodyScopeId === scopeId);
    const parameter = overlay?.parameters.find((candidate) => candidate.name === name);
    if (parameter) return { kind: "parameter", definition: overlay!, parameter };
  }
  return { kind: "undefined" };
};

/** Resolve a qualified module-body path without duplicating source namespace
 * traversal. Only the first segment is overlay-aware; once it resolves to a
 * source declaration, the canonical source path helper owns the remaining
 * segments && their source-order diagnostics. */
export const resolveModuleLexicalPath = <T, D = unknown>(
  input: ModuleLexicalResolutionInput<T, D>,
  statementIndex: number,
  path: DslReferencePath,
  position: ModuleLexicalResolutionPosition = {}
): ModuleLexicalPathLookup<T, D> => {
  if (path.segments.length === 0) return { kind: "undefined" };
  if (path.moduleBody) return { kind: "undefined" };
  if (path.absolute) return resolveSourceLexicalPath(input.sourceNamespace, statementIndex, path);

  const first = resolveModuleLexicalDeclaration(input, statementIndex, path.segments[0], position);
  if (path.segments.length === 1) return first;
  if (first.kind === "parameter" || first.kind === "iteration") {
    return {
      kind: "invalidOverlayTraversal",
      overlay: first.kind,
      name: path.segments[0],
      segment: path.segments[1],
      segmentIndex: 1
    };
  }
  if (first.kind !== "resolved") return first;
  const lookup = resolveSourceLexicalPathFromDeclaration(
    input.sourceNamespace,
    first.declaration,
    path.segments.slice(1)
  );
  // Module lexical resolution does not supply an external namespace resolver.
  // Keep an imported namespace fail-closed here instead of widening the
  // established module lookup contract to multi-document catalog payloads.
  return lookup.kind === "external" ? { kind: "undefined" } : lookup;
};

/** An export mapping starts inside the declaring Module and traverses only
 * authored Groups. Each hop uses the same source namespace as normal lookups. */
export const resolveModuleExportEntryTarget = <T, D>(
  input: ModuleLexicalResolutionInput<T, D>, blockIndex: number, bodyScopeId: ScopeId, path: readonly string[], terminalLayer = false
): { kind: "resolved"; declarations: readonly SourceLexicalDeclaration[] } |
   { kind: "invalid"; segmentIndex: number; reason: "unresolved" | "ambiguous" | "ineligible" } => {
  const declarations: SourceLexicalDeclaration[] = [];
  let previous: SourceLexicalDeclaration | undefined;
  for (const [i, name] of path.entries()) {
    const layer = terminalLayer && i + 1 === path.length;
    const lookup = previous
      ? resolveSourceLexicalPathFromDeclaration(input.sourceNamespace, previous, [name], layer ? { terminalNamespace: "layer" } : undefined)
      : layer
        ? resolveSourceLexicalPath(input.sourceNamespace, blockIndex, { absolute: false, segments: [name] }, { terminalNamespace: "layer" })
        : resolveModuleLexicalDeclaration(input, blockIndex, name, { scopeId: bodyScopeId });
    if (lookup.kind !== "resolved") {
      const wrongKind = layer && lookup.kind === "undefined" && (previous
        ? resolveSourceLexicalPathFromDeclaration(input.sourceNamespace, previous, [name]).kind === "resolved"
        : resolveModuleLexicalDeclaration(input, blockIndex, name, { scopeId: bodyScopeId }).kind !== "undefined");
      return { kind: "invalid", segmentIndex: i,
        reason: lookup.kind === "ambiguous" ? "ambiguous"
          : wrongKind || lookup.kind === "parameter" || lookup.kind === "iteration" ? "ineligible" : "unresolved" };
    }
    const declaration = lookup.declaration;
    if ((!previous && declaration.scopeId !== bodyScopeId) ||
        (i + 1 < path.length ? declaration.kind !== "group" && declaration.kind !== "namespace" :
          terminalLayer ? declaration.kind !== "layer" || declaration.statement.kind !== "layerDeclaration" :
          !(declaration.statement.kind === "sewing" && declaration.statement.operation === "panel" ||
            declaration.kind === "geometry" && declaration.statement.kind === "element" && !declaration.statement.extractPart ||
            (declaration.kind === "typedDeclaration" || declaration.kind === "recordValue") &&
            declaration.statement.kind === "typedDeclaration" && declaration.statement.bindingKind === "const"))) {
      return { kind: "invalid", segmentIndex: i, reason: "ineligible" };
    }
    declarations.push(declaration);
    previous = declaration;
  }
  return declarations.length ? { kind: "resolved", declarations } : { kind: "invalid", segmentIndex: 0, reason: "unresolved" };
};

type ModuleExportDeclaration = { kind: "declaration"; target: SourceLexicalDeclaration;
  declarations: readonly SourceLexicalDeclaration[]; conditionalPoint?: ConditionalPointExportReceipt };
type ModuleExportOperand<T> = { kind: "operand"; value: T; targetKey: string };
type ModuleExportRow<T> = { entry: DslModuleExportEntry; entryIndex: number } &
  (ModuleExportDeclaration | ModuleExportOperand<T>);

type ModuleExportBlockSite = { index: number; entries: readonly DslModuleExportEntry[] };

/** Shared all-or-nothing authority for the single direct export table. Keep
 * rejected entries for the semantic diagnostic owner, never for consumers. */
export const resolveModuleExportTable = <T, D, O = never>(
  input: ModuleLexicalResolutionInput<T, D>, blocks: readonly ModuleExportBlockSite[], scope: ScopeId,
  reportInvalid?: (blockIndex: number, entry: DslModuleExportEntry,
    reason: "unresolved" | "ambiguous" | "ineligible" | "duplicate", segmentIndex?: number) => void,
  bindOperand?: (blockIndex: number, entry: DslModuleExportEntry, entryIndex: number) => ModuleExportOperand<O> | undefined
) => {
  if (!blocks.length) return undefined;
  const block = blocks[0]!;
  const result = new Map<string, ModuleExportRow<O>>();
  if (blocks.length !== 1 || !input.sourceNamespace.scopeIndex.scopes.has(scope)) return { block, entries: result };

  const targetIds = new Set<string>();
  let invalid = false;
  for (const [entryIndex, entry] of block.entries.entries()) {
    if (entry.unassignedDraftExcluded) continue;
    const isLayer = entry.layerKeywordSpan !== undefined;
    if (isLayer !== (entry.publicLayerKeywordSpan !== undefined)) {
      invalid = true;
      reportInvalid?.(block.index, entry, "ineligible");
      continue;
    }
    const nameKey = moduleExportNameKey(entry.name, isLayer);
    let bound: ModuleExportDeclaration | ModuleExportOperand<O>;
    if (entry.optionalMarkerSpan) {
      // Only direct Module child then scopes are eligible. Check the first
      // name before resolving the RHS, so a second same-named namespace cannot
      // become invisible just because its point is misspelled or absent.
      const namespace = input.sourceNamespace;
      const groupName = entry.targetSegments[0]?.name;
      const direct = groupName ? namespace.declarationsByScopeAndName.get(scope)?.get(groupName) ?? [] : [];
      const branches = namespace.scopeIndex.scopes.get(scope)?.childIds.flatMap(id => {
        const branch = namespace.scopeIndex.scopes.get(id);
        return branch?.kind === "then" || branch?.kind === "else" ? [branch] : [];
      }) ?? [];
      const candidates = groupName ? branches.flatMap(branch =>
        (namespace.declarationsByScopeAndName.get(branch.id)?.get(groupName) ?? []).map(declaration => ({ branch, declaration }))) : [];
      const candidate = candidates.length === 1 ? candidates[0] : undefined;
      if (entry.targetSegments.length < 2 || isLayer || entry.shorthand || entry.referenceOperand ||
          entry.moduleBodyPath || entry.directConstSpan || direct.length || !candidate || candidate.branch.kind !== "then") {
        invalid = true;
        reportInvalid?.(block.index, entry, direct.length || candidates.length > 1 ? "ambiguous" : "ineligible", 0);
        continue;
      }
      const guardIndex = candidate.branch.openingStatementIndex;
      const guardId = guardIndex === null ? undefined : input.stableStatementIdByIndex.get(guardIndex);
      if (guardIndex === null || !guardId || candidate.declaration.kind !== "namespace" && candidate.declaration.kind !== "group") {
        invalid = true;
        reportInvalid?.(block.index, entry, "ineligible", 0);
        continue;
      }
      const lookup = resolveModuleExportEntryTarget(input, block.index, candidate.branch.id,
        entry.targetSegments.map(segment => segment.name));
      if (lookup.kind === "invalid") {
        invalid = true;
        reportInvalid?.(block.index, entry, lookup.reason, lookup.segmentIndex);
        continue;
      }
      const target = lookup.declarations.at(-1)!;
      if (lookup.declarations[0]?.statementId !== candidate.declaration.statementId ||
          target.kind !== "geometry" || target.statement.kind !== "element" || target.statement.category !== "point") {
        invalid = true;
        reportInvalid?.(block.index, entry, "ineligible", entry.targetSegments.length-1);
        continue;
      }
      bound = { kind: "declaration", target, declarations: lookup.declarations,
        conditionalPoint: { guardStatementId: guardId, guardStatementIndex: guardIndex, branch: "then" } };
    } else if (entry.referenceOperand) {
      // A syntax-only consumer cannot prove an operand, so it must not
      // advertise the ordinary rows of an incomplete mixed table either.
      const operand = !isLayer ? bindOperand?.(block.index, entry, entryIndex) : undefined;
      if (!operand) {
        invalid = true;
        reportInvalid?.(block.index, entry, "ineligible");
        continue;
      }
      bound = operand;
    } else if (entry.moduleBodyPath) {
      const lookup = resolveSourceLexicalPath(input.sourceNamespace, block.index, entry.moduleBodyPath, { moduleBodyGeometry: true });
      if (lookup.kind !== "resolved" || lookup.declaration.scopeId !== scope) {
        invalid = true;
        reportInvalid?.(block.index, entry, lookup.kind === "ambiguous" ? "ambiguous" : "ineligible", 0);
        continue;
      }
      bound = { kind: "declaration", target: lookup.declaration, declarations: [lookup.declaration] };
    } else {
      const lookup = resolveModuleExportEntryTarget(input, block.index, scope,
        entry.targetSegments.map(segment => segment.name), isLayer);
      if (lookup.kind === "invalid") {
        invalid = true;
        reportInvalid?.(block.index, entry, lookup.reason, lookup.segmentIndex);
        continue;
      }
      bound = { kind: "declaration", target: lookup.declarations.at(-1)!, declarations: lookup.declarations };
    }
    const targetKey = bound.kind === "operand" ? bound.targetKey : JSON.stringify(["declaration", bound.target.statementId]);
    if (targetIds.has(targetKey) || result.has(nameKey)) {
      invalid = true;
      reportInvalid?.(block.index, entry, "duplicate");
      continue;
    }
    targetIds.add(targetKey);
    result.set(nameKey, { ...bound, entry, entryIndex });
  }
  if (invalid) result.clear();
  return { block, entries: result };
};

/** Ordinary value/geometry projection of one complete table. Layer slots never enter this lookup. */
export const moduleExplicitExportTargets = <T, D>(
  input: ModuleLexicalResolutionInput<T, D>,
  statements: readonly DslStatement[],
  definitionIndex: number,
  definitionId: string
): ReadonlyMap<string, { target: SourceLexicalDeclaration; entryIndex: number }> | undefined => {
  const blocks = statements.flatMap((statement, index) =>
    statement.kind === "moduleExportBlock" && statement.enclosing?.statementIndex === definitionIndex
      ? [{ entries: statement.entries, index }] : []);
  const table = resolveModuleExportTable(input, blocks, `module:${definitionId}`);
  return table && new Map(Array.from(table.entries.values())
    .filter((slot): slot is typeof slot & ModuleExportDeclaration => slot.kind === "declaration" && slot.entry.layerKeywordSpan === undefined && !slot.conditionalPoint)
    .map(slot => [slot.entry.name, slot]));
};

const isDescendantOrSelf = (index: SourceLexicalNamespaceIndex, child: ScopeId, ancestor: ScopeId): boolean => {
  let current: ScopeId | null = child;
  while (current) {
    if (current === ancestor) return true;
    current = index.scopeIndex.scopes.get(current)?.parentId ?? null;
  }
  return false;
};

/** Shared scope ancestry proof used by Module semantic completion to classify
 * a nested dirty site without reimplementing lexical declaration lookup. */
export const isScopeWithin = isDescendantOrSelf;

/** Module bodies may resolve declarations only inside their own body scope.
 * Keep this boundary check beside the shared lookup so completion cannot
 * accidentally publish a document declaration that semantic analysis rejects. */
export const isModuleLookupVisibleWithinBody = <T, D = unknown>(
  sourceNamespace: SourceLexicalNamespaceIndex,
  lookup: ModuleLexicalLookup<T, D>,
  bodyScopeId: ScopeId
): boolean => {
  if (lookup.kind === "resolved") return isDescendantOrSelf(sourceNamespace, lookup.declaration.scopeId, bodyScopeId);
  if (lookup.kind === "iteration") {
    const scope = sourceNamespace.scopeIndex.scopeOfStatement.get(lookup.statementIndex);
    return Boolean(scope && isDescendantOrSelf(sourceNamespace, scope, bodyScopeId));
  }
  if (lookup.kind === "parameter") return lookup.definition.bodyScopeId === bodyScopeId;
  return false;
};
