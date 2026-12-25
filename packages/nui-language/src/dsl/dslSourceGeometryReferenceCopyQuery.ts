import type { CompiledDslDocument } from "./dslDocument";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import { authoredGeometrySemanticCandidates, authoredGeometryReadOnlyAuthority, authoredGeometryDeclarationCandidates, authoredGeneratedPartDeclarationCandidates, authoredTransformationTargetCandidates, proveAuthoredGeneratedPartDeclaration, authoredGeometrySiteOwner, authoredGeometryOperandTarget } from "./dslAuthoredGeometrySemanticSites";
import { constructionInputMetadata } from "./dslConstructionInputMetadata";
import { preferredDslCaretHits } from "./dslCaretTarget";
import { referenceSpellingGroupPath } from "./dslReferenceSpellingSite";
import { relativeReferenceSpellingPaths } from "./dslReferenceSpellingCandidates";
import { formatDslSourceReference, parseDslAuthoredConstructionInputReference, parseDslAuthoredGeometryOperandReference, parseDslAuthoredIndexedGeometryOperandReference, parseDslSourceReference, type DslReferencePath, type DslSourceReference, type DslReferenceSpellingPostfix } from "./dslReferenceTokens";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, resolveSourcePublicModuleMemberReceiver, staticSourceOwnerForStatement, sourcePresentationNamedScopePath } from "./sourceLexicalNamespaceIndex";
import { resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { transformationPrefixName } from "./transformationRecipes";
import { moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { isDslGeometryValueType, dslValueTypesEqual } from "./dslValueTypes";
import { collectionLengthForValueId } from "./geometryArraySemanticAnalysis";
import { readableRecordFields } from "./recordSemanticAnalysis";
import { isMaterializedForGroupTemplate } from "./moduleSemanticAnalysis";
import { staticCopyOrdinal, copyControlOwner, proveStaticCopyOccurrence, resolveStaticCopyOccurrencePath, proveCompletedCopyPrefix } from "./dslSourceGeometryCopyOccurrence";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import type { ModuleGeometrySourceTarget } from "./moduleSemanticTypes";

export type DslSourceGeometryReferenceCopyChoice = { text: string; kind: "full" | "equivalent" | "whole" };

const provedSpellings = (
  segments: readonly string[], absolute: boolean, parsed: DslSourceReference | null | undefined,
  sameReceiver: (path: DslReferencePath) => boolean,
  postfix: readonly DslReferenceSpellingPostfix[] = parsed?.postfix ?? []
): DslSourceGeometryReferenceCopyChoice[] => {
  const choices: DslSourceGeometryReferenceCopyChoice[] = [];
  const format = (path: DslReferencePath, steps = postfix) => {
    try {
      return formatDslSourceReference({ path, property: null, postfix: steps });
    } catch {
      return null;
    }
  };
  let fullPath: DslReferencePath | undefined;
  const add = (path: DslReferencePath) => {
    if (!sameReceiver(path)) return;
    const text = format(path);
    if (!text || choices.some(choice => choice.text === text)) return;
    fullPath ??= path;
    choices.push({ text, kind: choices.length ? "equivalent" : "full" });
  };
  if (parsed?.path.moduleBody) add(parsed.path);
  if (absolute) add({ absolute: true, segments: [...segments] });
  for (const path of relativeReferenceSpellingPaths(segments)) add(path);
  if (fullPath && (parsed?.property === "start" || parsed?.property === "end")) {
    const whole = format(fullPath, postfix.slice(0, -1));
    if (whole && !choices.some(choice => choice.text === whole)) choices.push({ text: whole, kind: "whole" });
  }
  return choices;
};

export const queryDslSourceGeometryReferenceCopy = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number
): DslSourceGeometryReferenceCopyChoice[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const map = compiled.statementMap;
  const authority=authoredGeometryReadOnlyAuthority(source,compiled);
  if (!authority || compiled.majorVersion !== 1 || !namespace || !map ||
      !Number.isSafeInteger(caret) || caret < 0 || caret > source.normalizedSource.length) return [];
  type Hit = {
    index: number; range: { from: number; to: number };
    declaration?: string;
    generatedPart?: { headStatementId: string | null; partIndex: number; name: string };
    transformationTarget?: { ordinal:number;text:string };
    operand?: { text: string; target: ModuleGeometrySourceTarget | null };
  };
  const hits: Hit[] = [];
  for(const declaration of authoredGeometryDeclarationCandidates(authority))hits.push(declaration);
  for(const part of authoredGeneratedPartDeclarationCandidates(authority))hits.push(part);
  for(const target of authoredTransformationTargetCandidates(authority))hits.push(target);
  if (analysis) {
    for (const site of authoredGeometrySemanticCandidates(source, compiled, analysis, true, "reference-copy", caret)) {
      if (site.kind !== "geometry-reference") continue;
      const { reference,authoredEndpoint } = site;
      // Inline coordinates have no drawable target, but their input slot does.
      const target = authoredGeometryOperandTarget(site) ?? (
        !authoredEndpoint && reference.resolution === "resolved" && reference.target?.kind === "constructionInput" &&
        reference.target.coordinate ? reference.target : null
      );
      hits.push({ index: site.sourceStatementIndex, range: site.range, operand: {
        text: authoredEndpoint?.text??reference.source,target
      } });
    }
  }
  const preferred = preferredDslCaretHits(hits, x => x.range, caret, source.normalizedSource.length);
  const [hit] = preferred;
  if (!hit || preferred.some(other => other.index !== hit.index || other.range.from !== hit.range.from ||
    other.range.to !== hit.range.to || other.declaration !== hit.declaration ||
    other.generatedPart?.headStatementId !== hit.generatedPart?.headStatementId ||
    other.generatedPart?.partIndex !== hit.generatedPart?.partIndex ||
    other.generatedPart?.name !== hit.generatedPart?.name || other.operand?.target !== hit.operand?.target ||
    other.transformationTarget?.ordinal!==hit.transformationTarget?.ordinal ||
    other.transformationTarget?.text!==hit.transformationTarget?.text)) return [];
  const hitOwner=authoredGeometrySiteOwner(authority,hit.index,hit.range);
  if(!hitOwner||(hit.declaration!==undefined&&hit.declaration!==hitOwner.statementId)||
    (hit.generatedPart&&hit.generatedPart.headStatementId!==hitOwner.statementId))return [];
  const useScope = namespace.scopeIndex.scopeOfStatement.get(hit.index);
  if (!useScope) return [];
  const closedOwner = (index: number) => staticSourceOwnerForStatement(namespace, index)?.boundary;
  const absoluteOwner = (provider: NonNullable<ReturnType<typeof closedOwner>>) =>
    provider.kind === "root" || (namespace.namespaceTransition === true && provider.kind === "module");
  const target = hit.operand?.target;
  const transformation=hit.transformationTarget;
  const recipe=transformation&&compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(hit.index);
  const operation=compiled.statements[hit.index];
  const selector=recipe&&transformation?recipe.targets[transformation.ordinal]:undefined;
  if(transformation&&(!recipe||!selector||operation?.kind!=="transformation"||
    recipe.sourceStatementId!==hitOwner.statementId||recipe.sourceStatementIndex!==hit.index||
    recipe.construction!==operation.construction||recipe.targets.length!==operation.targets.length||
    recipe.targets.some((entry,index)=>entry.source!==operation.targets[index]?.source)||
    selector.source!==transformation.text||hitOwner.expectedText!==transformation.text||selector.stagePath.length))return [];
  const occurrence=target?.kind==="forGroupOccurrence"?target:undefined;
  const indexedOccurrence=!!occurrence||selector?.occurrenceIndex!==undefined;
  const useLoop=indexedOccurrence?copyControlOwner(compiled,hit.index):null;
  const transformationControlOwner=(index:number)=>{
    const scope=namespace.scopeIndex.scopeOfStatement.get(index);
    return selector&&scope&&sourcePresentationNamedScopePath(compiled.statements,namespace,index)
      ? scopeChain(namespace.scopeIndex,scope).map(id=>namespace.scopeIndex.scopes.get(id))
        .find(value=>value?.kind==="root"||value?.kind==="module"||value?.kind==="example"):undefined;
  };
  const owner=closedOwner(hit.index)??useLoop?.boundary??transformationControlOwner(hit.index);
  if(!owner)return [];

  const input = target?.kind === "constructionInput" ? target : undefined;
  const indexed = target?.kind === "collectionIndex" ? target : undefined;
  const field = target?.kind === "recordFieldValue" ? target : undefined;
  const operandText=hit.operand?.text??transformation?.text;
  const simple = !input && operandText ? parseDslSourceReference(operandText) : null;
  const parsed = operandText ? (input ? parseDslAuthoredConstructionInputReference(operandText)
    : indexed||indexedOccurrence ? parseDslAuthoredIndexedGeometryOperandReference(operandText)
    : parseDslAuthoredGeometryOperandReference(operandText) ??
    (simple?.kind === "valid" && !simple.reference.postfix?.length ? simple.reference : null)):null;
  if (operandText && ((!target&&!selector) || !parsed || !indexed&&!indexedOccurrence&&parsed.occurrenceIndex !== null ||
      parsed.postfix?.some(step => step.kind === "index" ? !indexed&&!indexedOccurrence : step.optional))) return [];
  if(selector&&(parsed?.property??undefined)!==selector.endpointKey)return [];
  if (input && (parsed?.property !== "input." + input.argument || !input.sourceTarget && !input.coordinate)) return [];
  const property = input ? null : parsed?.property ?? null;
  if (property && property !== "start" && property !== "end") return [];
  // An implicit compiler prefix is tied to the original use site and owner,
  // not to how the receiver is written. Explicit stage selectors are excluded.
  if (target && "stagePath" in target && target.stagePath?.length) {
    const [stage] = target.stagePath;
    const prefix = Number(stage?.slice(transformationPrefixName(0).length - 1));
    if (target.stagePath.length !== 1 || stage !== "final" && stage !== "base" &&
        (!Number.isSafeInteger(prefix) || prefix < 0 || prefix >= hit.index || stage !== transformationPrefixName(prefix))) return [];
  }
  if (target && "pointKey" in target && (target.pointKey ?? null) !== property) return [];
  const moduleDefinition = owner.kind === "module" ? analysis?.definitions.find(x => x.bodyScopeId === owner.id) : undefined;
  const lexicalModule = moduleDefinition && map.statementIdByStatementIndex ? {
    sourceNamespace: namespace, stableStatementIdByIndex: map.statementIdByStatementIndex,
    parameterOverlays: [{ bodyScopeId: moduleDefinition.bodyScopeId, value: moduleDefinition,
      parameters: moduleDefinition.parameters.map(value => ({ index: value.parameterIndex, name: value.name, value })) }]
  } : undefined;
  if (owner.kind === "module" && !lexicalModule) return [];
  if (target?.kind === "parameter") {
    const lookup = lexicalModule && parsed && !parsed.path.absolute && (property
      ? parsed.postfix?.length === 1 && parsed.postfix[0]?.kind === "geometry" && target.geometryKind === "line"
      : !parsed.postfix?.length)
      ? resolveModuleLexicalPath(lexicalModule, hit.index, parsed.path) : null;
    return lookup?.kind === "parameter" && lookup.definition.value.statementId === target.definitionStatementId &&
      lookup.parameter.index === target.parameterIndex &&
      (!target.definitionIdentity || (target.definitionIdentity.documentId === analysis?.documentId &&
        target.definitionIdentity.localIdentity === target.definitionStatementId))
      ? provedSpellings([lookup.parameter.name], false, parsed, path =>
        path.segments.length === 1 && path.segments[0] === lookup.parameter.name) : [];
  }

  const member = parsed?.postfix?.[0]?.kind === "member" ? parsed.postfix[0].name : undefined;
  const siteIndex = hit.index;
  const resolveOwner = (path: DslReferencePath, generatedMember = !!member) => {
    if (lexicalModule && path.absolute && !namespace.namespaceTransition) return null;
    const resolved = path.moduleBody
      ? lexicalModule && !generatedMember && !property && target?.kind === "sourceGeometry"
        ? resolveSourceLexicalPath(namespace, siteIndex, path, { moduleBodyGeometry: true }) : null
      : lexicalModule && !generatedMember ? resolveModuleLexicalPath(lexicalModule, siteIndex, path)
        : resolveSourceLexicalPath(namespace, siteIndex, path, { authoredRolePath: true });
    if (lexicalModule && generatedMember && !path.absolute && resolveModuleLexicalPath(lexicalModule, siteIndex,
      { absolute: false, segments: path.segments.slice(0, 1) }).kind !== "resolved") return null;
    return resolved?.kind === "resolved" ? resolved.declaration : null;
  };

  if(indexedOccurrence){
    if(!parsed||parsed.path.moduleBody||member||parsed.occurrenceIndex===null||!analysis)return [];
    const ordinal=staticCopyOrdinal(parsed.occurrenceIndex);
    if(ordinal===null||parsed.postfix?.[0]?.kind!=="index"||
      parsed.postfix.length!==(property?2:1)||occurrence&&(
        occurrence.index?.ast.kind!=="numberLiteral"||occurrence.index.ast.value!==ordinal||
        occurrence.index.type?.kind!=="number"||occurrence.identity&&
        (occurrence.identity.documentId!==analysis.documentId||occurrence.identity.localIdentity!==occurrence.statementId))||
      selector&&(selector.occurrenceIndex!==parsed.occurrenceIndex||!/^\d+$/.test(selector.occurrenceIndex??"")))return [];
    const statementId=occurrence?.statementId??selector?.ownerId;
    const expectedIndex=occurrence?.statementIndex??(statementId?map.statementIndexByStatementId?.get(statementId):undefined);
    if(!statementId||expectedIndex===undefined)return [];
    const resolve=(path:DslReferencePath)=>{
      const lookup=lexicalModule?resolveModuleLexicalPath(lexicalModule,hit.index,path):
        resolveSourceLexicalPath(namespace,hit.index,path,{authoredRolePath:true});
      // For a mutation selector the compiler requires an ordinary lexical
      // owner; its copied value may also use the completed-template spelling.
      const declaration=lookup.kind==="resolved"?lookup.declaration:lookup.kind==="undefined"?
        resolveStaticCopyOccurrencePath(compiled,hit.index,path,statementId):null;
      return declaration?.kind==="geometry"&&declaration.statementId===statementId&&
        declaration.statementIndex===expectedIndex?declaration:null;
    };
    const receiver=resolve(parsed.path);
    const proof=receiver&&proveStaticCopyOccurrence(compiled,receiver,ordinal);
    const memberType=receiver&&moduleGeometryInterfaceTypeOfElement(receiver.statement);
    if(!receiver||!proof||!memberType||property&&memberType==="point"||
      occurrence&&(receiver.statement.kind!=="element"||receiver.statement.category!==occurrence.category||
        occurrence.geometryKind!==(memberType==="point"?"point":"line"))||
      proof.loop.boundary.id!==owner.id&&(owner.kind==="module"||proof.loop.boundary.kind!=="root")||
      !useLoop||useLoop.inactive||
      // Value reads require the available prefix at this use; a compiler-owned
      // mutation selector addresses the final static provider census instead.
      occurrence&&!proveCompletedCopyPrefix(compiled,receiver.statementIndex,hit.index,proof.loop,useLoop,ordinal)||
      selector&&resolveOwner(parsed.path)?.statementId!==statementId)return [];
    return provedSpellings([...proof.groups,receiver.name],absoluteOwner(proof.loop.boundary),parsed,path=>resolve(path)!==null);
  }

  if(selector){
    if(!parsed||!analysis||parsed.path.moduleBody)return [];
    const destination=(path:DslReferencePath)=>{
      const receiver=resolveOwner(path,!!member);
      if(!receiver)return null;
      if(member&&receiver.kind==="moduleInstance"){
        const proof=resolveSourcePublicModuleMemberReceiver(namespace,hit.index,path,analysis,compiled.moduleRuntimeContext,authority.root);
        const matches=proof?.definition.exports.filter(item=>item.kind==="geometry"&&item.name===member);
        const exported=matches?.length===1?matches[0]:undefined;
        if(exported?.kind!=="geometry"||exported.interfaceType==="point"||exported.backingTarget?.kind==="geometryValue"||
          exported.exportedStatementId!==selector.ownerId&&exported.sourceSlot?.targetStatementId!==selector.ownerId)return null;
        return {receiver,identity:exported.exportedIdentity??{documentId:proof?.documentId,localIdentity:exported.exportedStatementId}};
      }
      const selected=member?resolveSourceGeneratedPart(namespace,receiver,member):null;
      const resolved=member?(selected?.kind==="resolved"?selected.declaration:null):receiver;
      if(resolved?.kind!=="geometry"||moduleGeometryInterfaceTypeOfElement(resolved.statement)==="point"||
        resolved.statementId!==selector.ownerId||map.statementIndexByStatementId?.get(selector.ownerId)!==resolved.statementIndex||
        isMaterializedForGroupTemplate(compiled.statements,resolved.statementIndex))return null;
      return {receiver,identity:{localIdentity:resolved.statementId,documentId:analysis.documentId}};
    };
    const original=destination(parsed.path);
    const provider=original&&(closedOwner(original.receiver.statementIndex)??transformationControlOwner(original.receiver.statementIndex));
    const groups=original&&provider&&(referenceSpellingGroupPath(compiled,namespace,original.receiver.scopeId,provider.id)??
      sourcePresentationNamedScopePath(compiled.statements,namespace,original.receiver.statementIndex)?.names);
    if(!original||!provider||!groups||((owner.kind==="module"||provider.kind!=="root")&&provider.id!==owner.id))return [];
    return provedSpellings([...groups,original.receiver.name],absoluteOwner(provider),parsed,path=>{
      const candidate=destination(path);
      return !!candidate&&candidate.receiver.statementId===original.receiver.statementId&&
        candidate.receiver.statementIndex===original.receiver.statementIndex&&
        candidate.identity.localIdentity===original.identity.localIdentity&&candidate.identity.documentId===original.identity.documentId;
    });
  }
  if (hit.generatedPart) {
    const part = hit.generatedPart;
    const proof = proveAuthoredGeneratedPartDeclaration(authority,{...hit,generatedPart:part});
    if (!proof) return [];
    const {receiver,selected}=proof;
    const groups = receiver && referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, owner.id);
    if (!receiver || !groups) return [];
    return provedSpellings([...groups, receiver.name], absoluteOwner(owner), null, path => {
      const declaration = resolveOwner(path, true);
      if (declaration?.kind !== "extract" || declaration.statementId !== receiver.statementId ||
          declaration.statementIndex !== receiver.statementIndex) return false;
      const member = resolveSourceGeneratedPart(namespace, declaration, part.name);
      return member.kind === "resolved" && member.declaration.kind === "geometry" &&
        member.declaration.statementId === selected.id && member.declaration.statementIndex === selected.index;
    }, [{kind:"member",name:part.name,optional:false}]);
  }

  // The whole typed receiver + selector is the symbolic target. Never replace
  // it with the current stored geometry (aliases can intentionally differ).
  if (indexed || field) {
    if (!parsed || parsed.path.moduleBody) return [];
    const postfix = parsed.postfix ?? [];
    let statementId: string;
    let statementIndex: number;
    if (indexed) {
      const slot = postfix[0], ast = indexed.index.ast;
      const arrays = namespace.geometryArraySemanticAnalysis;
      const value = arrays?.valuesByStatementId.get(indexed.collectionValueId);
      if (slot?.kind !== "index" || postfix.length !== (property ? 2 : 1) ||
          ast.kind !== "numberLiteral" || indexed.index.type?.kind !== "number" ||
          !Number.isSafeInteger(ast.value) || ast.value < 0 ||
          !arrays || !value?.value || indexed.collectionLength === null ||
          ast.value >= indexed.collectionLength ||
          collectionLengthForValueId(arrays, indexed.collectionValueId) !== indexed.collectionLength ||
          value.statementIndex !== indexed.targetSourceOrder ||
          value.declaredValueType.kind !== "array" || !isDslGeometryValueType(value.declaredValueType.elementType) ||
          value.declaredValueType.elementType.kind !== indexed.elementInterfaceType ||
          value.type.elementType !== indexed.elementInterfaceType ||
          property && indexed.elementInterfaceType === "point") return [];
      statementId = value.statementId;
      statementIndex = value.statementIndex;
    } else {
      if (!field || field.record.kind !== "recordValue" || field.fieldPath || field.collectionIndex !== undefined ||
          postfix[0]?.kind !== "member" || postfix[0].name !== field.fieldName ||
          postfix.length !== (property ? 2 : 1) || !isDslGeometryValueType(field.valueType) ||
          property && field.valueType.kind === "point") return [];
      const records = namespace.recordSemanticAnalysis;
      const record = records?.valuesByStatementId.get(field.record.statementId);
      const definition = records?.definitionsByStatementId.get(field.record.typeIdentity);
      const fields = definition && readableRecordFields(definition).filter(item => item.name === field.fieldName);
      const selected = fields?.length === 1 ? fields[0] : undefined;
      if (!record || !record.constructor && !record.reference && !record.valueExpression ||
          record.valueExpression?.kind === "none" || record.typeReference.resolution !== "resolved" ||
          record.declaredValueType?.kind !== "record" || record.typeIdentity !== field.record.typeIdentity ||
          record.constructor && record.constructor.targetTypeIdentity !== record.typeIdentity ||
          record.reference && record.reference.targetTypeIdentity !== record.typeIdentity ||
          record.statementIndex !== field.record.statementIndex ||
          field.record.identity && (field.record.identity.localIdentity !== record.statementId ||
            field.record.identity.documentId !== analysis?.documentId) ||
          !selected || selected.identity.recordStatementId !== field.field.recordStatementId ||
          selected.identity.fieldIndex !== field.field.fieldIndex || !dslValueTypesEqual(selected.type, field.valueType)) return [];
      statementId = record.statementId;
      statementIndex = record.statementIndex;
    }
    if (map.statementIdByStatementIndex?.get(statementIndex) !== statementId ||
        map.statementIndexByStatementId?.get(statementId) !== statementIndex) return [];
    const resolveValue = (path: DslReferencePath) => {
      const declaration = resolveOwner(path, false);
      return declaration?.kind === (indexed ? "typedDeclaration" : "recordValue") &&
        declaration.statementId === statementId && declaration.statementIndex === statementIndex ? declaration : null;
    };
    const receiver = resolveValue(parsed.path);
    const provider = receiver && closedOwner(receiver.statementIndex);
    const groups = receiver && provider && referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
    if (!receiver || !provider || !groups ||
        ((owner.kind === "module" || provider.kind !== "root") && provider.id !== owner.id)) return [];
    return provedSpellings([...groups, receiver.name], absoluteOwner(provider), parsed, path => resolveValue(path) !== null);
  }
  if (target?.kind === "instanceViewMember") {
    if (!parsed || !lexicalModule || !moduleDefinition || !analysis || parsed.path.absolute ||
        parsed.path.moduleBody || parsed.path.segments.length !== 1 || member !== target.exportName ||
        parsed.postfix?.length !== (property ? 2 : 1)) return [];
    const resolveFormal = (path: DslReferencePath) => {
      if (path.absolute || path.moduleBody || path.segments.length !== 1) return null;
      const lookup = resolveModuleLexicalPath(lexicalModule, hit.index, path);
      if (lookup.kind !== "parameter" || lookup.definition.value.statementId !== target.definitionStatementId ||
          lookup.parameter.index !== target.parameterIndex || lookup.definition.value !== moduleDefinition ||
          target.definitionIdentity && (target.definitionIdentity.documentId !== analysis.documentId ||
            target.definitionIdentity.localIdentity !== moduleDefinition.statementId)) return null;
      return lookup.parameter.value;
    };
    const parameter = resolveFormal(parsed.path);
    const nominal = parameter?.instanceViewType;
    if (!parameter || !nominal || nominal.definitionStatementId !== target.producerDefinitionStatementId ||
        nominal.definitionIdentity?.documentId !== target.producerDocumentId ||
        nominal.definitionIdentity && nominal.definitionIdentity.localIdentity !== target.producerDefinitionStatementId) return [];
    const graph = compiled.moduleRuntimeContext;
    const producer = nominal.definitionIdentity ? graph?.definitionFor(nominal.definitionIdentity)
      : analysis.definitionsByStatementId.get(nominal.definitionStatementId);
    if (!producer || producer.statementId !== nominal.definitionStatementId ||
        nominal.definitionIdentity && (producer.identity?.documentId !== nominal.definitionIdentity.documentId ||
          producer.identity.localIdentity !== nominal.definitionIdentity.localIdentity)) return [];
    if (nominal.definitionIdentity && nominal.definitionIdentity.documentId !== graph?.rootDocumentId) {
      const saved = graph?.documentFor(nominal.definitionIdentity.documentId);
      if (!graph?.valid || saved?.source.kind !== "dependency-saved" || saved.sourceIdentity.kind !== "dependency-saved" ||
          saved.source.savedSourceFingerprint !== saved.sourceIdentity.savedSourceFingerprint) return [];
    }
    const exports = producer.exports.filter(item => item.name === member && item.kind === "geometry");
    const exported = exports.length === 1 ? exports[0] : undefined;
    const slot = exported?.sourceSlot, actual = target.sourceSlot;
    if (exported?.kind !== "geometry" || exported.ownerModuleDefinitionStatementId !== producer.statementId ||
        !slot || slot.conditionalPoint || property && exported.interfaceType === "point" ||
        producer.sourceExportEntries?.[slot.entryIndex] !== slot ||
        actual.blockStatementId !== slot.blockStatementId || actual.blockStatementIndex !== slot.blockStatementIndex ||
        actual.entryIndex !== slot.entryIndex || actual.name !== slot.name ||
        actual.targetStatementId !== slot.targetStatementId || actual.targetStatementIndex !== slot.targetStatementIndex ||
        actual.declarationStatementIds.length !== slot.declarationStatementIds.length ||
        actual.declarationStatementIds.some((id, index) => id !== slot.declarationStatementIds[index])) return [];
    // The receiver is a nominal formal, not any concrete supplying instance.
    // No absolute path or shorter member-only spelling is valid here.
    return provedSpellings([parameter.name], false, parsed, path => resolveFormal(path) === parameter);
  }

  if (target?.kind === "deferredModuleExport") {
    if (!analysis || !parsed || member !== target.exportName) return [];
    const graph = compiled.moduleRuntimeContext;
    const instance = target.instanceIdentity ? graph?.instanceFor(target.instanceIdentity)
      : analysis.instancesByStatementId.get(target.instanceStatementId);
    const definitionId = instance?.callee?.definitionIdentity;
    const definition = definitionId ? graph?.definitionFor(definitionId)
      : instance?.callee && analysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
    if (!definition || !instance || instance.calleeResolution !== "resolved" ||
        instance.statementId !== target.instanceStatementId || instance.statementIndex !== target.instanceStatementIndex ||
        instance.callerModuleDefinitionStatementId !== (moduleDefinition?.statementId ?? null)) return [];
    if (definitionId && definitionId.documentId !== graph?.rootDocumentId) {
      const saved = graph?.documentFor(definitionId.documentId);
      if (!graph?.valid || target.instanceIdentity?.documentId !== graph.rootDocumentId ||
          saved?.source.kind !== "dependency-saved" || saved.sourceIdentity.kind !== "dependency-saved" ||
          !target.exportedIdentity || target.exportedIdentity.documentId !== definitionId.documentId ||
          saved.source.savedSourceFingerprint !== saved.sourceIdentity.savedSourceFingerprint) return [];
    }
    const exports = definition.exports.filter(item => item.kind === "geometry" && item.name === member);
    const exported = exports.length === 1 ? exports[0] : undefined;
    if (exported?.kind !== "geometry" || property && exported.interfaceType === "point" ||
        (target.exportedIdentity && (exported.exportedIdentity?.localIdentity !== target.exportedIdentity.localIdentity ||
          exported.exportedIdentity?.documentId !== target.exportedIdentity.documentId))) return [];
    const resolveInstance = (path: DslReferencePath) => {
      // Module lexical lookup additionally excludes a formal parameter
      // shadowing an instance name. The canonical public-member receiver
      // proves namespace, callee document and exact instance for every
      // proposed spelling, the same as other public-member operations.
      if(lexicalModule){
        const local=(!path.absolute||namespace.namespaceTransition)&&resolveModuleLexicalPath(lexicalModule,hit.index,path);
        if(!local||local.kind!=="resolved"||local.declaration.statementId!==instance.statementId||
           local.declaration.statementIndex!==instance.statementIndex)return null;
      }
      const proof=resolveSourcePublicModuleMemberReceiver(namespace,hit.index,path,analysis,graph,authority.root);
      if(!proof||proof.instance.statementId!==instance.statementId||proof.instance.statementIndex!==instance.statementIndex||
         proof.definition.statementId!==definition.statementId||
         proof.definition.identity?.documentId!==definition.identity?.documentId)return null;
      return proof.receiver.lookup.kind==="resolved"?proof.receiver.lookup.declaration:null;
    };
    const receiver = resolveInstance(parsed.path);
    const provider = receiver && closedOwner(receiver.statementIndex);
    const groups = receiver && provider && referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
    if (!receiver || !provider || !groups) return [];
    return provedSpellings([...groups, receiver.name], absoluteOwner(provider), parsed,
      path => resolveInstance(path) !== null);
  }
  if (target && target.kind !== "constructionInput" && target.kind !== "sourceGeometry" && target.kind !== "geometryValue") return [];
  const direct = target?.kind === "constructionInput" ? null : target;
  if (direct?.identity && (direct.identity.localIdentity !== direct.statementId ||
      direct.identity.documentId !== analysis?.documentId)) return [];
  const targetId = input?.ownerStatementId ?? direct?.statementId ?? hit.declaration;
  const expectedIndex = input?.ownerStatementIndex ?? direct?.statementIndex;
  const targetIndex = targetId && map.statementIndexByStatementId?.get(targetId);
  if (typeof targetIndex !== "number" || (target && expectedIndex !== targetIndex)) return [];
  const destination = compiled.statements[targetIndex];
  // Re-resolving the same declaration with an unchanged selector preserves
  // the supplier's stage at the owner's argument, even for a narrower value.
  if (input) {
    const slot = constructionInputMetadata(destination, input.argument);
    if (slot.kind !== "geometry" || !slot.authored || slot.parameterKey !== input.parameterKey ||
        slot.interfaceType !== input.interfaceType) return [];
  }
  const geometryValue = destination?.kind === "typedDeclaration" && isDslGeometryValueType(destination.valueType);
  if (!destination || !geometryValue && !moduleGeometryInterfaceTypeOfElement(destination) ||
      property && (target?.kind === "sourceGeometry" ? target.geometryKind !== "line"
        : target?.kind !== "geometryValue" || target.declaredInterfaceType === "point")) return [];

  const resolve = (path: DslReferencePath) => {
    if (!member) return resolveOwner(path);
    const receiver = resolveOwner(path);
    const selected = receiver && resolveSourceGeneratedPart(namespace, receiver, member);
    return selected?.kind === "resolved" && selected.declaration.kind === "geometry" ? selected.declaration : null;
  };
  const receiver = parsed ? resolveOwner(parsed.path) : namespace.allDeclarations.find(d =>
    d.statementId === targetId && d.statementIndex === targetIndex &&
    d.kind === (geometryValue ? "typedDeclaration" : "geometry"));
  const provider = receiver && closedOwner(receiver.statementIndex);
  if (!receiver || !provider || ((owner.kind === "module" || provider.kind !== "root") && provider.id !== owner.id) ||
      (parsed && (resolve(parsed.path)?.statementId !== targetId || resolve(parsed.path)?.statementIndex !== targetIndex))) return [];
  const groups = referenceSpellingGroupPath(compiled, namespace, receiver.scopeId, provider.id);
  if (!groups) return [];
  return provedSpellings([...groups, receiver.name], absoluteOwner(provider), parsed,
    path => {
      const resolved = resolve(path);
      return resolved?.statementId === targetId && resolved?.statementIndex === targetIndex;
    });
};
