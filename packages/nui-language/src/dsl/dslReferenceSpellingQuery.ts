import { typedReferenceSpellingSiteAt } from "./dslReferenceSpellingTypedSite";
import { immutableGeometryOperandSpellingSiteAt, ordinaryReferenceSpellingSiteAt, outputLayerReferenceSpellingSiteAt } from "./dslReferenceSpellingSite";
import { extractOperandLookupIndex } from "./extractSemantic";
import type { CompiledDslDocument } from "./dslDocument";
import { formatDslReferencePath, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";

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
  scopeId: ScopeId | undefined
): string[] | null => {
  const groups: string[] = [];
  const index = namespace.scopeIndex;
  while (scopeId !== index.rootScopeId) {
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
  if (groupPath(compiled, namespace, namespace.scopeIndex.scopeOfStatement.get(useIndex)) === null) return {};
  const outputLayer = outputLayerReferenceSpellingSiteAt(source, compiled, useIndex, caret);
  const typed = outputLayer ? null : typedReferenceSpellingSiteAt(source, compiled, useIndex, caret) ??
    immutableGeometryOperandSpellingSiteAt(source, compiled, useIndex, caret);
  const geometry = typed || outputLayer ? null : ordinaryReferenceSpellingSiteAt(source, compiled, useIndex, caret);
  const site = outputLayer ?? typed ?? geometry;
  if (!site) return {};
  const lookupIndex = "lookupIndex" in site && typeof site.lookupIndex === "number" ? site.lookupIndex : useIndex;
  const { reference, range, declaration } = site;
  const generatedMember = geometry?.generatedMember;
  const pathOwner = generatedMember && geometry ? geometry.receiver : declaration;
  const groups = groupPath(compiled, namespace, pathOwner.scopeId);
  if (!groups) return {};
  const segments = [...groups, pathOwner.name];
  const provenEdit = (candidate: DslReferencePath): DslReferenceSpellingEdit | undefined => {
    const newText = spell(candidate);
    if (!newText || newText === reference.pathText ||
        (outputLayer && !candidate.absolute && candidate.segments.length === 1 && candidate.segments[0] === "default")) return undefined;
    const candidateReceiver = resolveSourceLexicalPath(namespace, lookupIndex, candidate,
      outputLayer ? { terminalNamespace: "layer" } : generatedMember ? { authoredRolePath: true } : {});
    if (candidateReceiver.kind !== "resolved" ||
        (generatedMember && candidateReceiver.declaration.statementId !== pathOwner.statementId)) return undefined;
    const lookup = generatedMember
      ? resolveSourceGeneratedPart(namespace, candidateReceiver.declaration, generatedMember) : candidateReceiver;
    if (lookup.kind !== "resolved" || lookup.declaration.statementId !== declaration.statementId) return undefined;
    if (outputLayer ? lookup.declaration.kind !== "layer"
      : typed ? lookup.declaration.kind !== declaration.kind || !typed.bindingProof(newText)
        : map.elementIdByStatementIndex.get(lookup.declaration.statementIndex) !== geometry?.targetId) return undefined;
    return { ...range, expectedText: reference.pathText, newText };
  };
  const expand = provenEdit({ absolute: true, segments });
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
