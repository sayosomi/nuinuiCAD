import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { StatementIdentity } from "../document/statementIdentity";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { DrawingModifierDefinition, DrawingModifierScalarSource } from "../model/cadDocumentTypes";
import { modifierConstScalarSource, modifierPublicColorReference, modifierPublicScalarSource, parseModifierConstLiteral } from "./dslModifierAuthoring";
import type { MaterializedExecutionStatement } from "./moduleMaterialization";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { DslDiagnostic, DslModifierProperty, DslStatement } from "./dslTypes";
import { resolveSourcePublicStyleColorConst, resolveSourceStylePaletteReceiver } from "./sourceLexicalNamespaceIndex";
import { isDslOptionalValueType, scalarTypeOfDslValueType } from "./dslValueTypes";
import { resolveModuleLexicalDeclaration } from "./moduleLexicalResolution";
import type { ModuleDefinitionSemantic, ModuleSemanticAnalysis, ResolvedModuleParameter } from "./moduleSemanticTypes";
import type { SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";

export type StyleModuleParameter = {
  definition: ModuleDefinitionSemantic;
  parameter: ResolvedModuleParameter;
};

const validPaintParameter = (parameter: ResolvedModuleParameter) =>
  !parameter.optional && !isDslOptionalValueType(parameter.valueType) &&
  scalarTypeOfDslValueType(parameter.valueType)?.kind === "string";

const containingModuleScope = (namespace: SourceLexicalNamespaceIndex, index: number) => {
  const scope = namespace.scopeIndex.scopeOfStatement.get(index);
  return scope ? scopeChain(namespace.scopeIndex, scope)
    .find(id => namespace.scopeIndex.scopes.get(id)?.kind === "module") : undefined;
};

/** Shared authored proof for compiler and language services. A closer ordinary
 * declaration or iteration binder owns the token instead of a parameter. */
export const resolveStyleModuleParameter = (
  namespace: SourceLexicalNamespaceIndex,
  statementIds: ReadonlyMap<number, StatementIdentity>,
  analysis: ModuleSemanticAnalysis,
  statementIndex: number,
  name: string
): { kind: "parameter" | "invalidType"; slot: StyleModuleParameter } | { kind: "other" | "iteration" } => {
  const bodyScope = containingModuleScope(namespace, statementIndex);
  if (!bodyScope) return { kind: "other" };
  const lookup = resolveModuleLexicalDeclaration({
    sourceNamespace: namespace,
    stableStatementIdByIndex: statementIds,
    parameterOverlays: analysis.definitions.filter(definition => definition.bodyScopeId === bodyScope).map(definition => ({
      bodyScopeId: definition.bodyScopeId,
      value: definition,
      parameters: definition.parameters.map(parameter => ({
        index: parameter.parameterIndex, name: parameter.name, value: parameter
      }))
    }))
  }, statementIndex, name);
  if (lookup.kind === "iteration") return { kind: "iteration" };
  if (lookup.kind !== "parameter") return { kind: "other" };
  const definition = lookup.definition.value;
  const parameter = lookup.parameter.value;
  if (parameter.definitionStatementId !== definition.statementId) return { kind: "other" };
  return {kind: validPaintParameter(parameter) ? "parameter" : "invalidType", slot: { definition, parameter }};
};

/** The structural pass defers only an authored nearest parameter in the
 * owning module. It proves no type, value or executable paint. */
export const isPreflightStyleModuleParameter = (
  namespace: SourceLexicalNamespaceIndex, ids: ReadonlyMap<number, StatementIdentity>,
  statements: readonly DslStatement[], index: number, name: string
) => {
  const bodyScopeId = containingModuleScope(namespace, index);
  if (!bodyScopeId) return false;
  const indexOfDefinition = namespace.scopeIndex.scopes.get(bodyScopeId)?.openingStatementIndex;
  const definition = indexOfDefinition != null ? statements[indexOfDefinition] : undefined;
  if (definition?.kind !== "moduleDefinition") return false;
  return resolveModuleLexicalDeclaration({
    sourceNamespace: namespace, stableStatementIdByIndex: ids, parameterOverlays: [{
      bodyScopeId, value: definition, parameters: definition.parameters.map((parameter, i) => ({
        index: i, name: parameter.name, value: parameter
      }))
    }]
  }, index, name).kind === "parameter";
};

/** Runtime IDs are not authored declaration identities or rename targets. */
export const stylePaintIdentity = (authoredStyleId: string, path: readonly string[]) =>
  `module-style-paint:${encodeIdentityTuple([authoredStyleId, ...path])}`;

type ColorProperty = import("./dslModifierAuthoring").ModifierColorProperty;
type DependentColor = { key: ColorProperty; property: DslModifierProperty; slot: StyleModuleParameter };
export type DependentStylePaint = {
  base: DrawingModifierDefinition;
  documentId?: DocumentId;
  ownerDefinitionStatementId: StatementIdentity;
  colors: readonly DependentColor[];
};

type SourceSlice = {
  statements: readonly DslStatement[];
  ids: ReadonlyMap<number, StatementIdentity>;
  namespace: SourceLexicalNamespaceIndex;
  analysis: ModuleSemanticAnalysis;
};
const paintPath = (entry: MaterializedExecutionStatement) => entry.runtimeInstancePath ?? entry.instancePath;
const pathKey = (path: readonly string[]) => encodeIdentityTuple(path);
const sameSpan = (a: {start: number; end: number}, b: {start: number; end: number}) =>
  a.start === b.start && a.end === b.end;

// Materialization provides the already-proven concrete call tree. The color
// proof reads only authored bindings and never runs scalar evaluation.
export const projectModuleStylePaints = (
  entries: readonly MaterializedExecutionStatement[],
  styles: readonly DependentStylePaint[],
  root: SourceSlice,
  runtime: ModuleRuntimeContext | undefined,
  diagnostics: DslDiagnostic[]
) => {
  const instances = new Map(entries.filter(entry => entry.origin?.kind === "moduleInstance")
    .map(entry => [pathKey(paintPath(entry)), entry]));
  const sourceFor = (id: DocumentId | undefined): SourceSlice | undefined => {
    if (!runtime) return root;
    const owner = runtime.documentFor(id);
    return owner && { statements: owner.statements, ids: owner.statementIdByStatementIndex,
      namespace: owner.sourceLexicalNamespace, analysis: owner.moduleSemanticAnalysis };
  };
  const resolved = (entry: MaterializedExecutionStatement) => {
    const origin = entry.origin!;
    const caller = sourceFor(origin.sourceDocumentId);
    const instance = caller?.analysis.instancesByStatementId.get(entry.sourceStatementId);
    const callee = instance?.callee;
    const definition = runtime ? runtime.definitionFor(callee?.definitionIdentity)
      : callee && root.analysis.definitionsByStatementId.get(callee.definitionStatementId);
    if (!caller || !instance || !definition || instance.calleeResolution !== "resolved" ||
        definition.statementId !== origin.moduleDefinitionStatementId ||
        caller.statements[instance.statementIndex] !== entry.statement) return null;
    return { instance, caller, definition };
  };
  type RefusalReason = "style-const-invalid-color" | "style-const-not-literal" | "style-const-unresolved";
  const fixedColor = (key: ColorProperty, text: string, refuse: (reason: RefusalReason) => void, source?: DrawingModifierScalarSource) => {
    const parsed = parseModifierConstLiteral(key, text);
    if (parsed.kind === "fixed") return { color: parsed.color, source };
    refuse(parsed.kind === "error" && parsed.code === "style-const-invalid-color"
      ? "style-const-invalid-color" : "style-const-not-literal");
    return null;
  };
  type RefusalSite = { line: number; documentId?: DocumentId; physical: DslPhysicalSpan };
  const prove = (entry: MaterializedExecutionStatement, slot: StyleModuleParameter, key: ColorProperty,
    recordSite: (site: RefusalSite) => void, recordReason: (reason: RefusalReason) => void):
    ReturnType<typeof fixedColor> => {
    for (;;) {
      const current = resolved(entry);
      if (!current || current.definition.statementId !== slot.definition.statementId ||
          current.definition.documentId !== slot.definition.documentId) return null;
      const param = current.definition.parameters[slot.parameter.parameterIndex];
      const binding = current.instance.parameterBindings[slot.parameter.parameterIndex];
      const defaults = binding?.state === "defaulted";
      const argument = entry.statement.kind === "moduleInstance" && binding?.argumentIndex != null
        ? entry.statement.arguments[binding.argumentIndex] : undefined;
      const authoredDefinition = sourceFor(current.definition.documentId)?.statements[current.definition.statementIndex];
      const defaultPhysical = authoredDefinition?.kind === "moduleDefinition" && param
        ? authoredDefinition.parameters[param.parameterIndex]?.defaultPhysicalSpan : undefined;
      const physical = defaults ? defaultPhysical : argument?.valuePhysicalSpan;
      if (physical) recordSite({
        line: defaults ? authoredDefinition!.line : entry.statement.line,
        documentId: defaults ? current.definition.documentId : entry.origin?.sourceDocumentId, physical
      });
      if (!param || !validPaintParameter(param) || !binding || binding.parameterIndex !== param.parameterIndex ||
          binding.value?.kind !== "scalar" || binding.value.expression.type?.kind !== "string") return null;
      const authored = defaults ? param.defaultValue : binding.state === "supplied" ? argument?.value : undefined;
      const span = defaults ? param.defaultSpan : argument?.valueSpan;
      if (!authored || !span || (defaults ? !binding.usesDefault || binding.argumentIndex !== null
        : binding.usesDefault || !binding.argumentSpan || !sameSpan(binding.argumentSpan, span))) return null;
      // Graph linking can copy the supplied/defaulted semantic binding. For a
      // default, read the checked expression from the actual definition owner,
      // never the caller's namespace or an object-coincidence comparison.
      const expr = defaults ? param.defaultExpression : binding.value.expression;
      if (!expr || expr.type?.kind !== "string") return null;
      if (expr.ast.kind === "stringLiteral" && expr.references.length === 0) return fixedColor(key, authored, recordReason);

      const reference = expr.references[0];
      const target = reference?.target;
      if (expr.ast.kind !== "reference" && expr.ast.kind !== "referenceAccess") {
        recordReason("style-const-not-literal");
        return null;
      }
      if (expr.references.length !== 1 || reference?.resolution !== "resolved" || !target) return null;
      const owner = defaults ? sourceFor(slot.definition.documentId) : current.caller;
      if (!owner) return null;
      if (target.kind === "parameter" && expr.ast.kind === "reference") {
        const frame = defaults ? entry : instances.get(pathKey(paintPath(entry).slice(0, -1)));
        const next = frame && resolved(frame);
        if (!frame || !next || target.definitionStatementId !== next.definition.statementId ||
            (target.definitionIdentity && (target.definitionIdentity.documentId !== next.definition.documentId ||
              target.definitionIdentity.localIdentity !== next.definition.statementId)) ||
            (defaults && target.parameterIndex >= param.parameterIndex)) return null;
        const parameter = next.definition.parameters[target.parameterIndex];
        if (!parameter) return null;
        // A forwarding edge shortens the instance path. A default edge keeps
        // the path and lowers the parameter index. No arbitrary depth cutoff.
        entry = frame;
        slot = { definition: next.definition, parameter };
        continue;
      }
      if ((target.kind === "documentBinding" || target.kind === "moduleLocal") && expr.ast.kind === "reference") {
        const declaration = owner.statements[target.statementIndex];
        if (owner.ids.get(target.statementIndex) !== target.statementId ||
            (target.identity && (target.identity.localIdentity !== target.statementId ||
              target.identity.documentId !== owner.analysis.documentId)) ||
            declaration?.kind !== "typedDeclaration" || declaration.bindingKind !== "const" ||
            isDslOptionalValueType(declaration.valueType) || scalarTypeOfDslValueType(declaration.valueType)?.kind !== "string") return null;
        return fixedColor(key, declaration.initializer, recordReason,
          modifierConstScalarSource(owner.analysis.documentId, target.statementId, declaration.name));
      }
      if (target.kind !== "deferredModuleScalarExport" || target.declaredType.kind !== "string") return null;
      const authoredPublic = modifierPublicColorReference(key, authored, true);
      const scope = authoredPublic && resolveSourceStylePaletteReceiver(owner.namespace,
        defaults ? current.definition.statementIndex : current.instance.statementIndex,
        authoredPublic.receiver.path, owner.analysis, runtime);
      if (!scope || authoredPublic.member.name !== target.exportName || scope.instance.statementId !== target.instanceStatementId ||
          scope.instance.statementIndex !== target.instanceStatementIndex ||
          (target.instanceIdentity && target.instanceIdentity.documentId !== scope.instance.documentId)) return null;
      const slotProof = resolveSourcePublicStyleColorConst(owner.namespace, scope, authoredPublic.member.name);
      return slotProof && slotProof.backing.statement.kind === "typedDeclaration" && slotProof.slot.targetStatementId === target.exportedStatementId &&
        slotProof.slot.targetStatementIndex === target.exportedStatementIndex &&
        (!target.exportedIdentity || (target.exportedIdentity.documentId === scope.documentId &&
          target.exportedIdentity.localIdentity === target.exportedStatementId))
        ? fixedColor(key, slotProof.backing.statement.initializer, recordReason,
          modifierPublicScalarSource(slotProof.documentId, slotProof.slot.blockStatementId, slotProof.slot.entryIndex, slotProof.slot.name)) : null;
    }
  };

  const modifiers: DrawingModifierDefinition[] = [];
  const dependentIds = new Set(styles.flatMap(style => style.base.sourceIdentity ? [style.base.sourceIdentity] : []));
  const published = new Set<string>();
  for (const entry of instances.values()) {
    const current = resolved(entry);
    if (!current) continue;
    for (const style of styles) {
      const authoredId = style.base.sourceIdentity;
      if (!authoredId || style.ownerDefinitionStatementId !== current.definition.statementId ||
          style.documentId !== current.definition.documentId) continue;
      const id = stylePaintIdentity(authoredId, paintPath(entry));
      const paint = { ...style.base, sourceIdentity: id };
      let valid = true;
      for (const item of style.colors) {
        const definitionSource = sourceFor(style.documentId);
        const declaredStyleProperty = definitionSource?.statements.find(candidate =>
          candidate.kind === "modifierProperty" && candidate.property === item.property);
        const refusal: { site?: RefusalSite; reason: RefusalReason } = { reason: "style-const-unresolved" };
        const color = prove(entry, item.slot, item.key,
          current => { refusal.site = current; }, value => { refusal.reason = value; });
        if (color) {
          paint[item.key] = color.color;
          if (color.source) paint.scalarSources = { ...paint.scalarSources, [item.key]: color.source };
          continue;
        }
        const {site, reason} = refusal;
        valid = false;
        const owner = runtime?.documentFor(site ? site.documentId : style.documentId);
        const physical = site?.physical ?? declaredStyleProperty?.payloadPhysicalSpans?.value;
        const segment = physical?.segments.length === 1 ? physical.segments[0] : undefined;
        const message = reason === "style-const-invalid-color" ? "style の引数は #RRGGBB の固定色で指定してください。"
          : reason === "style-const-not-literal" ? "style の引数には固定色のリテラルまたは直接定義した定数を指定してください。"
            : "style の引数を固定色として解決できません。";
        const styleSpan = declaredStyleProperty?.payloadPhysicalSpans?.value;
        const relatedInformation = site && styleSpan && site.documentId === style.documentId &&
          owner?.sourceIdentity.kind !== "dependency-saved" && styleSpan.sourceRevision === site.physical.sourceRevision
          ? [{ message: "この style で引数を参照しています。", physicalSpan: styleSpan }] : undefined;
        diagnostics.push({ severity: "error", line: site?.line ?? declaredStyleProperty?.line ?? entry.statement.line,
          column: 1, code: reason, message, ...(relatedInformation ? {relatedInformation} : {}),
          presentation: { key: "diagnostic." + reason, parameters: {
            name: item.slot.parameter.name, property: item.key
          } }, exactSpanOnly: true,
          ...(owner?.sourceIdentity.kind === "dependency-saved"
            ? (segment ? { location: { source: owner.sourceIdentity, range: segment } } : {})
            : physical ? { physicalSpan: physical, sourceRevision: physical.sourceRevision } : {})
        });
      }
      if (valid && !published.has(id)) { published.add(id); modifiers.push(paint); }
    }
  }
  return { modifiers, resolveStyleIdsForEntry: (ids: string[], entry: MaterializedExecutionStatement) => {
    const path = paintPath(entry);
    const callerPath = entry.origin?.kind === "moduleInstance" ? path.slice(0, -1) : path;
    return ids.map(id => dependentIds.has(id) ? stylePaintIdentity(id, callerPath) : id);
  } };
};
