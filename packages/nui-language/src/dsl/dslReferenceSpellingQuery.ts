import { constructionPointSpellingSiteAt } from "./dslReferenceSpellingConstructionPoint";
import { rootRecipeNamedPointSpellingSiteAt, rootSimpleRecipeHeaderSpellingSiteAt } from "./dslReferenceSpellingRecipeHeader";
import { importedPublicPointSpellingEdits } from "./dslReferenceSpellingImportedPoint";
import { importedModuleCalleeSpellingEdits } from "./dslReferenceSpellingImportedCallee";
import { localModuleSuppliedArgumentSpellingSiteAt } from "./dslReferenceSpellingModuleSuppliedArgument";
import { localModuleCalleeSpellingSiteAt } from "./dslReferenceSpellingModuleCallee";
import { moduleExportReferenceSpellingEdits } from "./dslReferenceSpellingModuleExport";
import { localModuleCollectionForSourceSpellingSiteAt, localControlledConstSpellingSiteAt, localGeneratedPropertySpellingSiteAt, localModuleBodyPointOffsetSpellingSiteAt, localModuleConstInitializerSpellingSiteAt, localModuleParameterDefaultSpellingSiteAt, moduleRecipeNumericSpellingSiteAt, rootModuleSameNameArgumentSpellingEdits, typedReferenceSpellingSiteAt } from "./dslReferenceSpellingTypedSite";
import { immutableGeometryOperandSpellingSiteAt, mirrorCopySpellingSiteAt, ordinaryReferenceSpellingSiteAt, outputOrPlacementReferenceSpellingSiteAt, publicLayerVisibilityReceiverSpellingSiteAt, publicStyleColorSpellingSiteAt } from "./dslReferenceSpellingSite";
import { extractOperandLookupIndex } from "./extractSemantic";
import type { CompiledDslDocument } from "./dslDocument";
import { formatDslReferencePath, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, resolveSourceLexicalPathSegments, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";

export type DslReferenceSpellingDirection = "shorten" | "expand";
export type DslReferenceSpellingEdit = { from: number; to: number; expectedText: string; newText: string };
export type DslReferenceSpellingEdits = Partial<Record<DslReferenceSpellingDirection, DslReferenceSpellingEdit>>;

const statementIndexAt = (compiled: CompiledDslDocument, offset: number) => {
  const statements = compiled.statements;
  let low = 0;
  let high = statements.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (statements[mid]!.documentRange.from <= offset) low = mid + 1;
    else high = mid;
  }
  return low - 1;
};

/** Only ordinary root, named Group, and named-part namespaces are spellable here. */
const groupPath = (
  compiled: CompiledDslDocument,
  namespace: SourceLexicalNamespaceIndex,
  scopeId: ScopeId | undefined,
  boundary = namespace.scopeIndex.rootScopeId
): string[] | null => {
  const groups: string[] = [];
  const index = namespace.scopeIndex;
  while (scopeId !== boundary) {
    const scope = scopeId === undefined ? undefined : index.scopes.get(scopeId);
    if ((scope?.kind !== "group" && scope?.kind !== "extract") || scope.openingStatementIndex === null || scope.parentId === null) return null;
    const opener = compiled.statements[scope.openingStatementIndex];
    if ((opener?.kind !== "group" && opener?.kind !== "extract") || !opener.name) return null;
    groups.push(opener.name);
    scopeId = scope.parentId;
  }
  return groups.reverse();
};

const spell = (path: DslReferencePath): string | null => {
  try {
    return formatDslReferencePath(path);
  } catch {
    return null;
  }
};

/** Prove alternate spellings of one authored reference from a borrowed current
 * compiler product. No compile, evaluation, graph acquisition or index build. */
export const queryDslReferenceSpellingEdits = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caret: number
): DslReferenceSpellingEdits => {
  if (!Number.isInteger(caret) || caret < 0 || caret > source.normalizedSource.length ||
      compiled.spans.sourceMap.source !== source.normalizedSource ||
      compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return {};

  const map = compiled.statementMap;
  const namespace = compiled.sourceLexicalNamespace;
  if (compiled.majorVersion !== 1 || !map || !namespace) return {};
  const useIndex = extractOperandLookupIndex(compiled.statements, statementIndexAt(compiled, caret));
  const use = compiled.statements[useIndex];
  if (use?.kind === "moduleExportBlock") return moduleExportReferenceSpellingEdits(source, compiled, useIndex, caret);
  if (use?.kind === "moduleInstance") {
    const argument = importedModuleCalleeSpellingEdits(source, compiled, useIndex, caret) ??
      rootModuleSameNameArgumentSpellingEdits(source, compiled, useIndex, caret);
    if (argument) return argument;
  }
  const publicPoint = use?.kind === "element" ? importedPublicPointSpellingEdits(source, compiled, useIndex, caret) : null;
  if (publicPoint) return publicPoint;
  const special = use?.kind === "element" && use.type === "symmetricCopyLine"
    ? mirrorCopySpellingSiteAt(source, compiled, useIndex, caret)
    : use?.kind === "element" && use.construction === "offset"
      ? (use.attrs.some(attr => attr.key === "from" && attr.value.endsWith("#input#from"))
          ? constructionPointSpellingSiteAt(source, compiled, useIndex, caret)
          : null) ?? (use.enclosing ? localModuleBodyPointOffsetSpellingSiteAt(source, compiled, use, useIndex, caret) : null)
    : use?.kind === "element" && use.type === "forGroup" && use.forSource
      ? localModuleCollectionForSourceSpellingSiteAt(source, compiled, useIndex, caret)
    : use?.kind === "transformation" ? rootSimpleRecipeHeaderSpellingSiteAt(source, compiled, use, useIndex, caret) ??
      rootRecipeNamedPointSpellingSiteAt(source, compiled, use, useIndex, caret) ?? moduleRecipeNumericSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "typedDeclaration" && use.enclosing ? localGeneratedPropertySpellingSiteAt(source, compiled, useIndex, caret) ??
        localModuleConstInitializerSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "moduleInstance" ? localModuleCalleeSpellingSiteAt(source, compiled, useIndex, caret) ??
        localModuleSuppliedArgumentSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "moduleDefinition" ? localModuleParameterDefaultSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "print" || use?.kind === "svg" || use?.kind === "place"
        ? outputOrPlacementReferenceSpellingSiteAt(source, compiled, useIndex, caret)
        : use?.kind === "layerDeclaration" ? publicLayerVisibilityReceiverSpellingSiteAt(source, compiled, useIndex, caret)
        : use?.kind === "modifierProperty" ? publicStyleColorSpellingSiteAt(source, compiled, useIndex, caret) : null;
  const closedScopeId = special && "closedScopeId" in special && typeof special.closedScopeId === "string"
    ? special.closedScopeId : undefined;
  const ordinaryScope = special || groupPath(compiled, namespace, namespace.scopeIndex.scopeOfStatement.get(useIndex)) !== null;
  const controlled = ordinaryScope ? null
    : use?.kind === "typedDeclaration" ? localControlledConstSpellingSiteAt(source, compiled, use, useIndex, caret)
    : use?.kind === "place" || use?.kind === "next" ? typedReferenceSpellingSiteAt(source, compiled, useIndex, caret)
    : null;
  if (!ordinaryScope && !controlled) return {};
  const typed = special ? null : controlled ?? typedReferenceSpellingSiteAt(source, compiled, useIndex, caret) ??
    immutableGeometryOperandSpellingSiteAt(source, compiled, useIndex, caret);
  const geometry = typed || special ? null : ordinaryReferenceSpellingSiteAt(source, compiled, useIndex, caret);
  const site = special ?? typed ?? geometry;
  if (!site) return {};
  const lookupIndex = "lookupIndex" in site && typeof site.lookupIndex === "number" ? site.lookupIndex : useIndex;
  const { reference, range, declaration } = site;
  const generatedMember = geometry?.generatedMember;
  const pathOwner = generatedMember && geometry ? geometry.receiver : declaration;
  const groups = groupPath(compiled, namespace, pathOwner.scopeId, closedScopeId);
  if (!groups) return {};
  const segments = [...groups, pathOwner.name];
  const provenEdit = (candidate: DslReferencePath): DslReferenceSpellingEdit | undefined => {
    const newText = spell(candidate);
    if (!newText || newText === reference.pathText ||
        (special?.terminalNamespace === "layer" && !candidate.absolute && candidate.segments.length === 1 &&
          candidate.segments[0] === "default")) return undefined;
    if (special && "candidateProof" in special && typeof special.candidateProof === "function") {
      return special.candidateProof(candidate) ? { ...range, expectedText: reference.pathText, newText } : undefined;
    }
    if (special) {
      const proof = resolveSourceLexicalPathSegments(namespace, lookupIndex, candidate, { terminalNamespace: special.terminalNamespace });
      const target = proof.segments.at(-1);
      return proof.lookup.kind === "resolved" && target?.kind === declaration.kind && target.statementId === declaration.statementId
        ? { ...range, expectedText: reference.pathText, newText } : undefined;
    }
    const candidateReceiver = resolveSourceLexicalPath(namespace, lookupIndex, candidate,
      generatedMember ? { authoredRolePath: true } : {});
    if (candidateReceiver.kind !== "resolved" ||
        (generatedMember && candidateReceiver.declaration.statementId !== pathOwner.statementId)) return undefined;
    const lookup = generatedMember
      ? resolveSourceGeneratedPart(namespace, candidateReceiver.declaration, generatedMember) : candidateReceiver;
    if (lookup.kind !== "resolved" || lookup.declaration.statementId !== declaration.statementId) return undefined;
    if (typed ? lookup.declaration.kind !== declaration.kind || !typed.bindingProof(newText)
      : map.elementIdByStatementIndex.get(lookup.declaration.statementIndex) !== geometry?.targetId) return undefined;
    return { ...range, expectedText: reference.pathText, newText };
  };
  const expand = provenEdit({ absolute: closedScopeId === undefined, segments });
  let shorten: DslReferenceSpellingEdit | undefined;
  // A shorter suffix cannot be longer in characters than a suffix that
  // includes it. Try just this declaration's relative path suffixes.
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const candidate = provenEdit({ absolute: false, segments: segments.slice(index) });
    if (candidate && candidate.newText.length < reference.pathText.length) {
      shorten = candidate;
      break;
    }
  }
  return { ...(shorten ? { shorten } : {}), ...(expand ? { expand } : {}) };
};
