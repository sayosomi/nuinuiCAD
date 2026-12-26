import { constructionInputSpellingSiteAt } from "./dslReferenceSpellingConstructionInput";
import { authoredLogicalStatementEnvelopeAtIndex, sourceAndCompiledMatch } from "./sourceOwnership";
import { instanceViewReferenceSpellingEdits } from "./dslReferenceSpellingInstanceView";
import { geometrySetReferenceSpellingEdits } from "./dslReferenceSpellingGeometrySet";
import { sourceOperationGraphContext } from "../document/sourceOperationAuthority";
import { constructionPointSpellingSiteAt } from "./dslReferenceSpellingConstructionPoint";
import { rootGeneratedRecipeHeaderSpellingSiteAt, rootRecipeNamedPointSpellingSiteAt, rootSimpleRecipeHeaderSpellingSiteAt } from "./dslReferenceSpellingRecipeHeader";
import { importedPublicPointSpellingEdits } from "./dslReferenceSpellingImportedPoint";
import { importedModuleCalleeSpellingEdits } from "./dslReferenceSpellingImportedCallee";
import { localModuleSuppliedArgumentSpellingSiteAt } from "./dslReferenceSpellingModuleSuppliedArgument";
import { localModuleCalleeSpellingSiteAt } from "./dslReferenceSpellingModuleCallee";
import { moduleExportReferenceSpellingEdits } from "./dslReferenceSpellingModuleExport";
import { localModuleRecipeSpellingSiteAt, localModuleCollectionForSourceSpellingSiteAt, localControlledConstSpellingSiteAt, localGeneratedPropertySpellingSiteAt, localModuleBodyPointOffsetSpellingSiteAt, localModuleStaticGeometrySpellingSiteAt, localModuleGeneratedEndpointSpellingSiteAt, localModuleConstInitializerSpellingSiteAt, localModuleParameterDefaultSpellingSiteAt, localModuleSameNameArgumentSpellingEdits, sourceCarryReferenceSpellingSiteAt, typedReferenceSpellingSiteAt } from "./dslReferenceSpellingTypedSite";
import { immutableGeometryOperandSpellingSiteAt, mirrorCopySpellingSiteAt, ordinaryReferenceSpellingSiteAt, outputOrPlacementReferenceSpellingSiteAt, publicLayerVisibilityReceiverSpellingSiteAt, publicStyleColorSpellingSiteAt, referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import { extractOperandLookupIndex } from "./extractSemantic";
import type { CompiledDslDocument } from "./dslDocument";
import { referenceSpellingCandidateEdits } from "./dslReferenceSpellingCandidates";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, resolveSourceLexicalPathSegments, sameSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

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

/** Prove alternate spellings of one authored reference from a borrowed current
 * compiler product. No compile, evaluation, graph acquisition or index build. */
export const queryDslReferenceSpellingEdits = (
  source: SourceSnapshot,
  compiled: CompiledDslDocument,
  caret: number
): DslReferenceSpellingEdits => {
  if (!Number.isSafeInteger(caret) || caret < 0 || caret > source.normalizedSource.length ||
      !sourceAndCompiledMatch(source, compiled) ||
      (compiled.moduleRuntimeContext && sourceOperationGraphContext(compiled).status !== "ready")) return {};
  const map=compiled.statementMap, namespace=compiled.sourceLexicalNamespace;
  if (compiled.majorVersion !== 1 || !map || !namespace) return {};
  const useIndex = extractOperandLookupIndex(compiled.statements, statementIndexAt(compiled, caret));
  // Every producer, including imported/exported forms, must use the exact
  // current physical authored owner. The shared helper validates the
  // compiler-selected projection without a whole-document scan.
  const envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,useIndex);
  if(!envelope)return {};
  const {segments}=envelope;
  const edits=referenceSpellingEditsAtOwner(source,compiled,caret,useIndex,map,namespace);
  const fenced: DslReferenceSpellingEdits={};
  for(const direction of ["shorten","expand"] as const){
    const edit=edits[direction];
    if(!edit||!Number.isSafeInteger(edit.from)||!Number.isSafeInteger(edit.to)||edit.to<=edit.from||
      source.normalizedSource.slice(edit.from,edit.to)!==edit.expectedText||
      edit.expectedText===edit.newText||
      !segments.some(segment=>segment.from<=edit.from&&edit.to<=segment.to))continue;
    fenced[direction]=edit;
  }
  return fenced;
};

const referenceSpellingEditsAtOwner = (
  source:SourceSnapshot, compiled:CompiledDslDocument, caret:number,useIndex:number,
  map:NonNullable<CompiledDslDocument["statementMap"]>,
  namespace:NonNullable<CompiledDslDocument["sourceLexicalNamespace"]>
):DslReferenceSpellingEdits=>{
  const use = compiled.statements[useIndex];
  if (use?.kind === "geometrySet" || use?.kind === "geometrySetApply") return geometrySetReferenceSpellingEdits(source,compiled,useIndex,caret);
  if (use?.kind === "moduleDefinition") {
    const view=instanceViewReferenceSpellingEdits(source,compiled,useIndex,caret);
    if(view)return view;
  }
  if (use?.kind === "moduleExportBlock") return moduleExportReferenceSpellingEdits(source, compiled, useIndex, caret);
  if (use?.kind === "moduleInstance") {
    const argument = importedModuleCalleeSpellingEdits(source, compiled, useIndex, caret) ??
      localModuleSameNameArgumentSpellingEdits(source, compiled, useIndex, caret);
    if (argument) return argument;
  }
  const publicPoint = use?.kind === "element" ? importedPublicPointSpellingEdits(source, compiled, useIndex, caret) : null;
  if (publicPoint) return publicPoint;
  const special = constructionInputSpellingSiteAt(source,compiled,useIndex,caret) ?? sourceCarryReferenceSpellingSiteAt(source,compiled,useIndex,caret) ?? (use?.kind === "element" && use.type === "symmetricCopyLine"
    ? mirrorCopySpellingSiteAt(source, compiled, useIndex, caret)
    : use?.kind === "element" && use.construction === "offset"
      ? (use.attrs.some(attr => attr.key === "from" && attr.value.endsWith("#input#from"))
          ? constructionPointSpellingSiteAt(source, compiled, useIndex, caret)
          : null) ?? (use.enclosing
            ? localModuleStaticGeometrySpellingSiteAt(source, compiled, use, useIndex, caret) ??
              localModuleBodyPointOffsetSpellingSiteAt(source, compiled, use, useIndex, caret)
            : null)
    : use?.kind === "element" && (use.construction === "label" || use.construction === "segment" || use.construction === "polar" || use.construction === "intersection") && use.enclosing
      ? localModuleStaticGeometrySpellingSiteAt(source, compiled, use, useIndex, caret)
    : use?.kind === "element" && use.construction === "bezier" && use.enclosing
      ? localModuleGeneratedEndpointSpellingSiteAt(source, compiled, use, useIndex, caret)
    : use?.kind === "element" && use.type === "forGroup" && use.forSource
      ? localModuleCollectionForSourceSpellingSiteAt(source, compiled, useIndex, caret)
    : use?.kind === "transformation" ? rootSimpleRecipeHeaderSpellingSiteAt(source, compiled, use, useIndex, caret) ??
      rootGeneratedRecipeHeaderSpellingSiteAt(source, compiled, use, useIndex, caret) ??
      rootRecipeNamedPointSpellingSiteAt(source, compiled, use, useIndex, caret) ??
      localModuleRecipeSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "typedDeclaration" && use.enclosing ? localGeneratedPropertySpellingSiteAt(source, compiled, useIndex, caret) ??
        localModuleConstInitializerSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "moduleInstance" ? localModuleCalleeSpellingSiteAt(source, compiled, useIndex, caret) ??
        localModuleSuppliedArgumentSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "moduleDefinition" ? localModuleParameterDefaultSpellingSiteAt(source, compiled, useIndex, caret)
      : use?.kind === "print" || use?.kind === "svg" || use?.kind === "place"
        ? outputOrPlacementReferenceSpellingSiteAt(source, compiled, useIndex, caret)
        : use?.kind === "layerDeclaration" ? publicLayerVisibilityReceiverSpellingSiteAt(source, compiled, useIndex, caret)
        : use?.kind === "modifierProperty" ? publicStyleColorSpellingSiteAt(source, compiled, useIndex, caret) : null);
  const closedScopeId = special && "closedScopeId" in special && typeof special.closedScopeId === "string"
    ? special.closedScopeId : undefined;
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(useIndex);
  const useChain = scopeId ? scopeChain(namespace.scopeIndex,scopeId) : [];
  // A control body's use-site is not itself an addressable namespace. Its
  // external target still needs an ordinary named declaration path and the
  // same source/typed binding proof as a root drawable reference.
  const rootControlUse = use?.kind === "element" && isGeometryDeclarationCategory(use.category) &&
    useChain.some(id => ["then","else","forGroup"].includes(namespace.scopeIndex.scopes.get(id)?.kind ?? "")) && useChain.at(-1) === namespace.scopeIndex.rootScopeId &&
    useChain.every(id => {
      const kind = namespace.scopeIndex.scopes.get(id)?.kind;
      return kind === "root" || kind === "namespace" || kind === "group" || kind === "then" || kind === "else" || kind === "forGroup";
    });
  const ordinaryScope = special || referenceSpellingGroupPath(compiled, namespace, scopeId) !== null || rootControlUse;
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
  const groups = referenceSpellingGroupPath(compiled, namespace, pathOwner.scopeId, closedScopeId);
  if (!groups) return {};
  const segments = [...groups, pathOwner.name];
  return referenceSpellingCandidateEdits({
    source,range,expectedText:reference.pathText,segments,expansionAbsolute:closedScopeId===undefined,
    shortenOnly:Boolean(special&&"shortenOnly" in special),
    proveCandidate:(candidate,newText)=>{
      if(special?.terminalNamespace==="layer"&&!candidate.absolute&&candidate.segments.length===1&&candidate.segments[0]==="default")return false;
      if(special&&"candidateProof" in special&&typeof special.candidateProof==="function")return special.candidateProof(candidate);
      if(special){
        const proof=resolveSourceLexicalPathSegments(namespace,lookupIndex,candidate,{terminalNamespace:special.terminalNamespace});
        const target=proof.segments.at(-1);
        return proof.lookup.kind==="resolved"&&sameSourceLexicalDeclaration(target,declaration);
      }
      const candidateReceiver=resolveSourceLexicalPath(namespace,lookupIndex,candidate,generatedMember?{authoredRolePath:true}:{});
      if(candidateReceiver.kind!=="resolved"||(generatedMember&&!sameSourceLexicalDeclaration(candidateReceiver.declaration,pathOwner)))return false;
      const lookup=generatedMember?resolveSourceGeneratedPart(namespace,candidateReceiver.declaration,generatedMember):candidateReceiver;
      if(lookup.kind!=="resolved"||!sameSourceLexicalDeclaration(lookup.declaration,declaration))return false;
      return typed?typed.bindingProof(newText)
        :map.elementIdByStatementIndex.get(lookup.declaration.statementIndex)===geometry?.targetId;
    }
  });
};
