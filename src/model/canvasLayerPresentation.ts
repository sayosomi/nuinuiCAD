import { sourceLexicalCaptionsFor } from "./sourceLexicalCaptions";
import { runtimeTemplateIdsByGeneratedId } from "./runtimeOccurrence";
import type {
  CompiledDslDocument,
  DslDocumentData,
  DslStatement,
  CanvasModuleOrigin,
  ModuleMaterialization,
  SourceLexicalNamespaceIndex
} from "@nuinuicad/nui-language";
import { compileDslLayerVisibilityValues, DEFAULT_SOURCE_LAYER_ID, isDslNamedLayerVisibilityName, moduleParameterScalarBindingIdFor, moduleScalarBindingIdFor } from "@nuinuicad/nui-language";
import type { CadElement, ElementId, EvaluationResult } from "../types/geometry";
import { isContainerElement } from "@nuinuicad/nui-language";
import { runtimeOnlyElementTypes } from "../types/geometry";
import { projectEffectiveDrawableLayers, type SourceLayerAssignment } from "./effectiveDrawableLayer";

type CanvasLayerVisibilityValue = NonNullable<DslDocumentData["sourceLayerVisibilityValues"]> extends ReadonlyMap<number, infer Value>
  ? Value : never;

export type CanvasLayerDeclaration = {
  identity: string;
  name: string;
  ownerPath: readonly string[];
  instanceOwned?: true;
  visibility?: CanvasLayerVisibilityValue;
  sourceNameRange?: { from: number; to: number };
};

export type CanvasSourceLayerTarget =
  | { kind: "default" }
  | { kind: "declaration"; statementId: string; sourceNameRange?: { from: number; to: number } }
  | { kind: "public"; reference: string; layerStatementId: string; definitionDocumentId?: string; instancePath: readonly string[] };

/** Read-only authoring provenance, separate from a visibility-edit target. */
export type CanvasLayerDefinition = {
  documentId: string;
  statementId: string;
  nameRange: { from: number; to: number };
};
export type CanvasLayerDefinitionSelection =
  | { kind: "group"; name: string }
  | { kind: "row"; name: string; rowId?: string; from: number; to: number };

export type CanvasLayerRow = {
  /** Stable per-document Layer identity, or a legacy transient name key. */
  id: string;
  name: string;
  label: string;
  isDefault: boolean;
  /** null means no current, proven boolean result. */
  sourceVisible?: boolean | null;
  /** Canvas gate after applying any explicit root name setting. */
  effectiveSourceVisible?: boolean | null;
  /** Display only: never sent into the evaluator or formal output. */
  viewVisible?: boolean | null;
  hasViewOverride?: true;
  sourceTarget?: CanvasSourceLayerTarget;
  /** View-only capability; never grants a Source authoring target. */
  viewOnlyTarget?: true;
  definition?: CanvasLayerDefinition;
  /** Exact read-only association sites, separate from source editing. */
  assignmentSites?: readonly string[];
  sourceControl?: CanvasLayerVisibilityValue;
  hasPublicOverride?: true;
  sourceReadOnly?: true;
  sourceGroup?: { bindingId: string; name: string; sourceOffset?: number; impact: "nonLayer" | "unknown" };
};

/** A panel-local preference tied to the last proved effective Source default. */
export type CanvasLayerViewOverride = { rowId: string; sourceVisible: boolean; visible: boolean };

export const canvasLayerSourceDefault = (row: CanvasLayerRow): boolean | null | undefined =>
  row.isDefault ? row.sourceVisible : row.effectiveSourceVisible;

export const canToggleCanvasLayerView = (row: CanvasLayerRow): boolean =>
  Boolean(row.sourceTarget || row.viewOnlyTarget);

// An immutable view-only mutation shared by the registered Canvas hosts.
// The caller remains responsible for current-frame authority.
export const changeCanvasLayerViewOverrides = (
  current: ReadonlyMap<string, CanvasLayerViewOverride>,
  rows: readonly CanvasLayerRow[],
  visible?: boolean
): ReadonlyMap<string, CanvasLayerViewOverride> => {
  const next = new Map(current);
  let changed = false;
  for (const row of rows) {
    const sourceVisible = canvasLayerSourceDefault(row);
    if (typeof sourceVisible !== "boolean") continue;
    if (visible === undefined || visible === sourceVisible) changed = next.delete(row.id) || changed;
    else if (current.get(row.id)?.visible !== visible || current.get(row.id)?.sourceVisible !== sourceVisible) {
      next.set(row.id, { rowId: row.id, sourceVisible, visible });
      changed = true;
    }
  }
  return changed ? next : current;
};

export type CanvasNamedLayerGroup = {
  name: string;
  state: "on" | "off" | "mixed" | "unavailable";
  editableName: boolean;
  setting?: boolean;
  rows: readonly CanvasLayerRow[];
};

export type CanvasLayerMembership = {
  layerIdentity: string;
  layerName: string;
  /** Present only when the author wrote an explicit `in Layer` clause. */
  explicit?: true;
};

/** Serializable compiler projection for one source document in a Module graph. */
export type CanvasLayerSourceDocument = {
  documentId: string;
  declarations: readonly CanvasLayerDeclaration[];
  /** Source-only instance-site label, keyed by authored statement identity. */
  instanceSiteLabels?: readonly (readonly [string,string])[];
  defaultVisibility?: CanvasLayerVisibilityValue;
  namedVisibility?: readonly { name: string; visibility: boolean }[];
  bindingControls?: DslDocumentData["sourceLayerBindingControls"];
  publicSlots?: DslDocumentData["sourcePublicLayerVisibilitySlots"];
  publicVisibility?: readonly {
    layerStatementId: string;
    definitionDocumentId?: string;
    instancePath: readonly string[];
    reference: string;
    visibility: CanvasLayerVisibilityValue;
  }[];
  membershipsBySourceStatementId: readonly (readonly [string, CanvasLayerMembership])[];
  membershipsByElementId: readonly (readonly [ElementId, CanvasLayerMembership])[];
};

export type CanvasLayerPresentation = {
  layers: readonly CanvasLayerRow[];
  /** Name-level controls exist only for the Source-backed surface. */
  namedGroups?: readonly CanvasNamedLayerGroup[];
  hiddenLayerIds: ReadonlySet<string>;
  viewOverrides?: ReadonlyMap<string, CanvasLayerViewOverride>;

  layerIdByElementId: ReadonlyMap<ElementId, string>;
  /** Module body drawables whose document-qualified source membership is unavailable. */
  unmappedModuleDrawableIds: ReadonlySet<ElementId>;
  calculationOnlyElementIds?: ReadonlySet<ElementId>;
};

export type CanvasLayerMaterialization = Partial<Pick<ModuleMaterialization, "rootDocumentId">> & {
  originByRuntimeElementId: ReadonlyMap<ElementId, CanvasModuleOrigin>;
};

/** Stable Canvas view key. Lexical declaration identities remain source-qualified separately. */
export const canvasLayerVisibilityKeyForName = (name: string): string =>
  name === "default" ? DEFAULT_SOURCE_LAYER_ID : `canvas-layer-name:${JSON.stringify(name)}`;

const canvasSourceLayerKey = (documentId: string, declarationId: string, instancePath: readonly string[]) =>
  declarationId === DEFAULT_SOURCE_LAYER_ID ? DEFAULT_SOURCE_LAYER_ID
    : `canvas-source-layer:${JSON.stringify([documentId, declarationId, instancePath])}`;

const sourceVisibleFor = (
  visibility: CanvasLayerVisibilityValue | undefined,
  path: readonly string[],
  evaluation: EvaluationResult
): boolean | null => {
  if (!visibility) return true;
  if (visibility.kind === "literal") return visibility.value;
  if ((visibility.kind === "moduleLocal" || visibility.kind === "moduleParameter") && path.length === 0) return null;
  const bindingId = visibility.kind === "binding" ? visibility.bindingId
    : visibility.kind === "moduleLocal"
      ? moduleScalarBindingIdFor(path, visibility.definitionStatementId, visibility.statementId)
      : moduleParameterScalarBindingIdFor(path, visibility.slot.definitionStatementId, String(visibility.slot.parameterIndex));
  const scalar = evaluation.computedScalarBindings?.get(bindingId);
  return scalar?.status === "ok" && scalar.value.kind === "boolean" ? scalar.value.value : null;
};

const ownerPathFor = (
  declarationScopeId: string,
  namespace: SourceLexicalNamespaceIndex,
  statements: readonly DslStatement[]
): { segments: string[]; instanceOwned: boolean } => {
  const segments: string[] = [];
  let instanceOwned = false;
  let scopeId: string | null = declarationScopeId;
  while (scopeId) {
    const scope = namespace.scopeIndex.scopes.get(scopeId);
    if (!scope) break;
    if (scope.kind === "module") instanceOwned = true;
    if ((scope.kind === "module" || scope.kind === "group" || scope.kind === "namespace") && scope.openingStatementIndex !== null) {
      const statement = statements[scope.openingStatementIndex];
      const name = statement?.name?.trim();
      segments.unshift(`${scope.kind === "module" ? "Module" : scope.kind === "namespace" ? "Namespace" : "Group"} ${name || "(unnamed)"}`);
    }
    scopeId = scope.parentId;
  }
  return { segments, instanceOwned };
};

const membershipProjectionFor = (
  namespace: SourceLexicalNamespaceIndex
): readonly (readonly [string, CanvasLayerMembership])[] =>
  [...namespace.layerMembershipsByStatementIndex.values()].map((membership) => [
    membership.sourceStatementId,
    {
      layerIdentity: membership.layerIdentity,
      layerName: membership.layerName,
      ...(membership.explicit ? { explicit: true as const } : {})
    }
  ] as const);

/** Build the serializable layer source view from the existing compiler owners. */
export const canvasLayerSourceDocumentFor = ({
  documentId,
  sourceLexicalNamespace,
  statements,
  document,
  visibilityValues = document?.sourceLayerVisibilityValues
}: {
  documentId: string;
  sourceLexicalNamespace: SourceLexicalNamespaceIndex;
  statements: readonly DslStatement[];
  document?: DslDocumentData | null;
  visibilityValues?: ReadonlyMap<number, CanvasLayerVisibilityValue>;
}): CanvasLayerSourceDocument => {
  const namespaceDeclarations = new Map(sourceLexicalNamespace.layerDeclarations.map((declaration) => [
    declaration.statementId,
    declaration
  ]));
  const declarations = (document?.sourceLayerDeclarations ?? sourceLexicalNamespace.layerDeclarations.map((declaration) => ({
    identity: declaration.statementId,
    name: declaration.name
  }))).map((declaration) => {
    const lexicalDeclaration = namespaceDeclarations.get(declaration.identity);
    const ownership = lexicalDeclaration
      ? ownerPathFor(lexicalDeclaration.scopeId, sourceLexicalNamespace, statements)
      : { segments: [], instanceOwned: false };
    const visibility = lexicalDeclaration
      ? visibilityValues?.get(lexicalDeclaration.statementIndex)
      : undefined;
    const name = lexicalDeclaration?.statement.namePhysicalSpan;
    const sourceNameRange = name?.segments.length === 1 ? name.segments[0] : undefined;
    return {
      identity: declaration.identity,
      name: declaration.name,
      ...(sourceNameRange ? { sourceNameRange } : {}),
      ownerPath: ownership.segments,
      ...(ownership.instanceOwned ? { instanceOwned: true as const } : {}),
      ...(visibility ? { visibility } : {})
    };
  });

  const lexicalMemberships = membershipProjectionFor(sourceLexicalNamespace);
  const membershipsBySourceStatementId = document?.sourceLayerMembershipsBySourceStatementId
    ? [...document.sourceLayerMembershipsBySourceStatementId.entries()].map(([statementId, membership]) => [
        statementId,
        {
          layerIdentity: membership.layerIdentity,
          layerName: membership.layerName,
          ...(membership.explicit ? { explicit: true as const } : {})
        }
      ] as const)
    : lexicalMemberships;
  const membershipsByElementId = document?.sourceLayerMembershipsByElementId
    ? [...document.sourceLayerMembershipsByElementId.entries()].map(([elementId, membership]) => [
        elementId,
        {
          layerIdentity: membership.layerIdentity,
          layerName: membership.layerName,
          ...(membership.explicit ? { explicit: true as const } : {})
        }
      ] as const)
    : [];

  const defaultVisibility = document?.sourceLayerVisibilityValues?.get(statements.findIndex(
    statement => statement.kind === "layerDeclaration" && statement.configuration?.kind === "default"
  ));
  const publicVisibility = document?.sourcePublicLayerVisibilityConfigurations?.flatMap(configuration => {
    const visibility = document.sourceLayerVisibilityValues?.get(configuration.statementIndex);
    return visibility ? [{ ...configuration, visibility }] : [];
  });
  const lexicalCaptions=sourceLexicalCaptionsFor({sourceLexicalNamespace,statements});
  const instanceSiteLabels=sourceLexicalNamespace.namespaceTransition?sourceLexicalNamespace.allDeclarations.flatMap(declaration=>{
    if(declaration.kind!=="moduleInstance")return [];
    const path=lexicalCaptions(declaration.scopeId);
    return path?[[declaration.statementId,[...path.map(scope=>scope.label),declaration.name].join("::")] as const]:[];
  }):undefined;
  return { documentId, declarations, membershipsBySourceStatementId, membershipsByElementId,
    ...(instanceSiteLabels ? {instanceSiteLabels} : {}),
    ...(defaultVisibility ? { defaultVisibility } : {}),
    ...(document?.sourceNamedLayerVisibilitySettings?.length ? {
      namedVisibility: document.sourceNamedLayerVisibilitySettings.map(({ name, visibility }) => ({ name, visibility }))
    } : {}),
    ...(document?.sourceLayerBindingControls?.length ? { bindingControls: document.sourceLayerBindingControls } : {}),
    ...(publicVisibility?.length ? { publicVisibility } : {}),
    ...(document?.sourcePublicLayerVisibilitySlots?.length ? { publicSlots: document.sourcePublicLayerVisibilitySlots } : {})
  };
};

type CanvasSavedLayerSource = Pick<NonNullable<CompiledDslDocument["moduleRuntimeContext"]>["documentsById"] extends ReadonlyMap<unknown, infer Value> ? Value : never,
  "documentId" | "sourceLexicalNamespace" | "statements" | "statementIdByStatementIndex" | "moduleSemanticAnalysis">;

export const canvasSavedLayerSourceDocumentFor = (source: CanvasSavedLayerSource): CanvasLayerSourceDocument => {
  const values = compileDslLayerVisibilityValues(
    source.statements, source.sourceLexicalNamespace, source.statementIdByStatementIndex,
    source.moduleSemanticAnalysis, undefined
  ).values;
  return canvasLayerSourceDocumentFor({
    documentId: String(source.documentId), sourceLexicalNamespace: source.sourceLexicalNamespace,
    statements: source.statements, visibilityValues: values
  });
};

export const canvasLayerSourceDocumentForCompiled = (
  compiledDocument: CompiledDslDocument | undefined,
  fallbackDocumentId = "root"
): CanvasLayerSourceDocument | null => {
  if (!compiledDocument?.sourceLexicalNamespace) return null;
  return canvasLayerSourceDocumentFor({
    documentId: String(compiledDocument.moduleRuntimeContext?.rootDocumentId ?? fallbackDocumentId),
    sourceLexicalNamespace: compiledDocument.sourceLexicalNamespace,
    statements: compiledDocument.statements,
    document: compiledDocument.document
  });
};

/**
 * Projects compiler-owned layer identities onto concrete Canvas drawables.
 * Module bodies resolve through source provenance; generated occurrences
 * inherit through the evaluator's generated-to-template rows.
 */
export const projectCanvasLayerPresentation = ({
  rootDocumentId: explicitRootDocumentId,
  compiledDocument,
  sourceDocuments = [],
  moduleMaterialization,
  elements,
  evaluation,
  hiddenLayerIds = new Set<string>(),
  sourceVisibility = false,
  viewOverrides
}: {
  rootDocumentId?: string;
  compiledDocument?: CompiledDslDocument;
  sourceDocuments?: readonly CanvasLayerSourceDocument[];
  moduleMaterialization?: CanvasLayerMaterialization;
  elements: readonly CadElement[];
  evaluation: EvaluationResult;
  hiddenLayerIds?: ReadonlySet<string>;
  sourceVisibility?: boolean;
  viewOverrides?: ReadonlyMap<string, CanvasLayerViewOverride>;
}): CanvasLayerPresentation => {
  const rootDocumentId = String(
    explicitRootDocumentId ?? moduleMaterialization?.rootDocumentId ?? compiledDocument?.moduleRuntimeContext?.rootDocumentId ?? "root"
  );
  const hasGraphRootSourceDocument = sourceDocuments.some((sourceDocument) =>
    sourceDocument.documentId === rootDocumentId
  );
  const rootSourceDocument = hasGraphRootSourceDocument
    ? null
    : canvasLayerSourceDocumentForCompiled(compiledDocument, rootDocumentId);
  const documents = new Map<string, CanvasLayerSourceDocument>();
  for (const sourceDocument of sourceDocuments) {
    documents.set(sourceDocument.documentId, sourceDocument);
  }
  if (rootSourceDocument) documents.set(rootSourceDocument.documentId, rootSourceDocument);
  if (sourceVisibility || [...hiddenLayerIds].some(id => id.startsWith("canvas-source-layer:"))) {
    for (const source of compiledDocument?.moduleRuntimeContext?.documentsById.values() ?? []) {
      const docId = String(source.documentId);
      if (docId !== rootDocumentId && !documents.has(docId)) documents.set(docId, canvasSavedLayerSourceDocumentFor(source));
    }
    return projectSourceCanvasLayers(rootDocumentId, documents, elements, evaluation, moduleMaterialization, viewOverrides);
  }
  const layerByName = new Map<string, CanvasLayerRow>([["default", {
    id: DEFAULT_SOURCE_LAYER_ID,
    name: "default",
    label: "default",
    isDefault: true
  }]]);
  const membershipBySourceIdentity = new Map<string, SourceLayerAssignment>();
  const assignmentByElementId = new Map<ElementId, SourceLayerAssignment>();
  for (const sourceDocument of documents.values()) {
    for (const declaration of sourceDocument.declarations) {
      if (!layerByName.has(declaration.name)) {
        layerByName.set(declaration.name, {
          id: canvasLayerVisibilityKeyForName(declaration.name),
          name: declaration.name,
          label: declaration.name,
          isDefault: false
        });
      }
    }
    for (const [sourceStatementId, membership] of sourceDocument.membershipsBySourceStatementId) {
      membershipBySourceIdentity.set(JSON.stringify([sourceDocument.documentId, sourceStatementId]), {
        layerIdentity: membership.layerIdentity,
        layerName: membership.layerName,
        explicit: membership.explicit === true
      });
    }
    for (const [elementId, membership] of sourceDocument.membershipsByElementId) {
      assignmentByElementId.set(elementId, {
        layerIdentity: membership.layerIdentity,
        layerName: membership.layerName,
        explicit: membership.explicit === true
      });
    }
  }
  let rows = [...layerByName.values()];

  const unmappedModuleDrawableIds = new Set<ElementId>();
  const drawableRuntimeIds = new Set(elements
    .filter((element) => !evaluation.calculationOnlyElementIds?.has(element.id)&&!isContainerElement(element) && !runtimeOnlyElementTypes.has(element.type))
    .map((element) => element.id));
  for (const [elementId, origin] of moduleMaterialization?.originByRuntimeElementId ?? []) {
    if (evaluation.calculationOnlyElementIds?.has(elementId)||(origin.kind !== "moduleBody" && origin.kind !== "moduleInstance")) continue;
    const sourceDocumentId = String(origin.sourceDocumentId ?? moduleMaterialization?.rootDocumentId ?? rootDocumentId);
    const assignment = membershipBySourceIdentity.get(JSON.stringify([sourceDocumentId, origin.sourceStatementId]));
    if (assignment) assignmentByElementId.set(elementId, assignment);
    else if (origin.kind === "moduleBody" && drawableRuntimeIds.has(elementId)) unmappedModuleDrawableIds.add(elementId);
  }

  for(const element of elements){
    if(element.effectiveApplyLayer)assignmentByElementId.set(element.id,{...element.effectiveApplyLayer,explicit:true});
  }
  const generatedTemplateById = runtimeTemplateIdsByGeneratedId(evaluation.forGroupGeneratedRows);
  for (const generatedId of generatedTemplateById.keys()) {
    if (unmappedModuleDrawableIds.has(generatedTemplateById.get(generatedId)!)) unmappedModuleDrawableIds.add(generatedId);
  }
  const effectiveMembershipByElementId = projectEffectiveDrawableLayers({ elements, assignmentByElementId, generatedTemplateById,calculationOnlyElementIds:evaluation.calculationOnlyElementIds });
  if(evaluation.calculationOnlyElementIds?.size){
    const usedNames=new Set([...effectiveMembershipByElementId.values()].map(layer=>layer.layerName));
    const rootNames=new Set(documents.get(rootDocumentId)?.declarations.filter(declaration=>!declaration.instanceOwned).map(declaration=>declaration.name));
    rows=rows.filter(row=>row.isDefault||rootNames.has(row.name)||usedNames.has(row.name));
  }
  const layerIdByElementId = new Map<ElementId, string>([...effectiveMembershipByElementId]
    .map(([elementId, membership]) => [elementId, canvasLayerVisibilityKeyForName(membership.layerName)]));
  for (const [generatedId, templateId] of generatedTemplateById) {
    if (!evaluation.calculationOnlyElementIds?.has(generatedId)&&!layerIdByElementId.has(generatedId) && layerIdByElementId.has(templateId)) {
      layerIdByElementId.set(generatedId, layerIdByElementId.get(templateId)!);
    }
  }

  return { layers: rows, hiddenLayerIds: new Set(hiddenLayerIds), layerIdByElementId, unmappedModuleDrawableIds, ...(evaluation.calculationOnlyElementIds ? { calculationOnlyElementIds: evaluation.calculationOnlyElementIds } : {}) };
};

const projectSourceCanvasLayers = (
  rootDocumentId: string,
  documents: ReadonlyMap<string, CanvasLayerSourceDocument>,
  elements: readonly CadElement[],
  evaluation: EvaluationResult,
  materialization?: CanvasLayerMaterialization,
  viewOverrides?: ReadonlyMap<string, CanvasLayerViewOverride>
): CanvasLayerPresentation => {
  const root = documents.get(rootDocumentId);
  const namedVisibility = new Map(root?.namedVisibility?.map(({ name, visibility }) => [name, visibility] as const));
  const controls = new Map((root?.bindingControls ?? []).map(control => [control.sourceBindingId, control] as const));
  const groupFor = (control: CanvasLayerVisibilityValue | undefined) => control?.kind === "binding" ? controls.get(control.bindingId) : undefined;
  const defaultGroup = groupFor(root?.defaultVisibility);
  const rows = new Map<string, CanvasLayerRow>([[DEFAULT_SOURCE_LAYER_ID, {
    id: DEFAULT_SOURCE_LAYER_ID, name: "default", label: "default", isDefault: true,
    sourceVisible: sourceVisibleFor(root?.defaultVisibility, [], evaluation),
    sourceTarget: { kind: "default" },
    ...(root?.defaultVisibility ? { sourceControl: root.defaultVisibility } : {}),
    ...(defaultGroup ? { sourceGroup: defaultGroup } : {})
  }]]);
  const overrides = new Map<string, NonNullable<CanvasLayerSourceDocument["publicVisibility"]>[number]>();
  for (const configuration of root?.publicVisibility ?? []) {
    const key = canvasSourceLayerKey(configuration.definitionDocumentId ?? rootDocumentId, configuration.layerStatementId, configuration.instancePath);
    overrides.set(key, configuration);
  }
  const slotsById = new Map((root?.publicSlots ?? []).map(slot =>
    [canvasSourceLayerKey(slot.definitionDocumentId ?? rootDocumentId, slot.layerStatementId, slot.instancePath), slot] as const));
  const declarations = new Map<string, CanvasLayerDeclaration>();
  const memberships = new Map<string, CanvasLayerMembership>();
  const sourceKey = (documentId: string, statementId: string) => JSON.stringify([documentId, statementId]);
  const elementsById = new Map(elements.map(element => [element.id, element] as const));
  const instanceIdByPath = new Map<string, ElementId>();
  const sourceInstanceLabels=new Map<string,string>();
  const instanceSites=new Map([...documents.values()].flatMap(doc=>(doc.instanceSiteLabels??[]).map(([id,label])=>[sourceKey(doc.documentId,id),label] as const)));
  for (const [id, origin] of materialization?.originByRuntimeElementId ?? []) {
    if (origin.kind !== "moduleInstance") continue;
    const pathKey=JSON.stringify(origin.runtimeInstancePath ?? origin.instancePath);
    instanceIdByPath.set(pathKey,id);
    const label=origin.sourceStatementId&&instanceSites.get(sourceKey(String(origin.sourceDocumentId??rootDocumentId),origin.sourceStatementId));
    if(label)sourceInstanceLabels.set(pathKey,label);
  }
  const instanceLabelFor = (path: readonly string[]) => {
    const labels=path.map((_,index)=>sourceInstanceLabels.get(JSON.stringify(path.slice(0,index+1))));
    if(labels.length&&labels.every(label=>label!==undefined))return labels.join("::");
    const instanceId = instanceIdByPath.get(JSON.stringify(path));
    const instance = instanceId === undefined ? undefined : elementsById.get(instanceId);
    if (instance?.type !== "moduleInstance" || !instance.name) return undefined;
    const segments = [instance.name];
    const visited = new Set([instance.id]);
    let parentId = instance.parentGroupId;
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = elementsById.get(parentId);
      if (!parent) break;
      if ((parent.type === "group" || parent.type === "moduleInstance") && parent.name) segments.unshift(parent.name);
      parentId = parent.parentGroupId;
    }
    return segments.join("::");
  };
  const addRow = (documentId: string, layerId: string, path: readonly string[]): string => {
    const id = canvasSourceLayerKey(documentId, layerId, path);
    if (rows.has(id)) return id;
    const declaration = declarations.get(sourceKey(documentId, layerId));
    if (!declaration) return id;
    const override = overrides.get(id);
    const slot = slotsById.get(id);
    const instanceLabel = declaration.instanceOwned ? instanceLabelFor(path) : undefined;
    const label = override?.reference ?? slot?.reference ??
      [...(instanceLabel ? [instanceLabel] : []), ...declaration.ownerPath, declaration.name].join(" / ");
    const publicTarget = override ?? slot;
    const sourceTarget: CanvasSourceLayerTarget | undefined = publicTarget ? {
      kind: "public", reference: publicTarget.reference, layerStatementId: publicTarget.layerStatementId,
      definitionDocumentId: publicTarget.definitionDocumentId, instancePath: publicTarget.instancePath
    } : documentId === rootDocumentId && !declaration.instanceOwned ? {
      kind: "declaration", statementId: declaration.identity, sourceNameRange: declaration.sourceNameRange
    } : undefined;
    const sourceControl = override?.visibility ?? declaration.visibility;
    const sourceGroup = override || (documentId === rootDocumentId && !declaration.instanceOwned) ? groupFor(sourceControl)
      : slot?.callerBindingId ? controls.get(slot.callerBindingId)
      : slot?.callerParameter ? { bindingId: slot.callerParameter.key, name: slot.callerParameter.name,
        sourceOffset: slot.callerParameter.sourceOffset, impact: "unknown" as const }
      : slot?.definitionControl ? { bindingId: slot.definitionControl.key, name: slot.definitionControl.name,
        sourceOffset: slot.definitionControl.sourceOffset, impact: "unknown" as const } : undefined;
    const sourceReadOnly = !override && (slot?.callerParameterReadOnly || (slot?.callerBindingId && !sourceGroup));
    const sourceVisible = sourceVisibleFor(sourceControl, override ? [] : path, evaluation);
    rows.set(id, { id, name: declaration.name, label, isDefault: false, sourceVisible,
      effectiveSourceVisible: namedVisibility.get(declaration.name) ?? sourceVisible,
      ...(sourceTarget ? { sourceTarget } : {}),
      ...(declaration.sourceNameRange ? { definition: {
        documentId, statementId: declaration.identity, nameRange: declaration.sourceNameRange
      } } : {}),
      ...(sourceControl ? { sourceControl } : {}),
      ...(sourceGroup ? { sourceGroup } : {}),
      ...(sourceReadOnly ? { sourceReadOnly: true as const } : {}),
      ...(override ? { hasPublicOverride: true as const } : {})
    });
    return id;
  };
  for (const doc of documents.values()) {
    for (const declaration of doc.declarations) declarations.set(sourceKey(doc.documentId, declaration.identity), declaration);
    for (const [statementId, membership] of doc.membershipsBySourceStatementId) memberships.set(sourceKey(doc.documentId, statementId), membership);
  }
  for (const declaration of root?.declarations ?? []) {
    if (!declaration.instanceOwned) addRow(rootDocumentId, declaration.identity, []);
  }
  const calculationOnlyPath=(path:readonly string[])=>path.some((_,index)=>{const id=instanceIdByPath.get(JSON.stringify(path.slice(0,index+1)));return !!id&&evaluation.calculationOnlyElementIds?.has(id);});
  for (const slot of slotsById.values()) {
    if(calculationOnlyPath(slot.instancePath))continue;
    addRow(slot.definitionDocumentId ?? rootDocumentId, slot.layerStatementId, slot.instancePath);
  }
  for (const override of overrides.values()) {
    if(calculationOnlyPath(override.instancePath))continue;
    addRow(override.definitionDocumentId ?? rootDocumentId, override.layerStatementId, override.instancePath);
  }
  const assignmentByElementId = new Map<ElementId, SourceLayerAssignment>();
  const assign = (elementId: ElementId, docId: string, membership: CanvasLayerMembership, path: readonly string[]) => {
    if(evaluation.calculationOnlyElementIds?.has(elementId))return;
    const declaration = declarations.get(sourceKey(docId, membership.layerIdentity));
    const layerIdentity = addRow(docId, membership.layerIdentity, declaration?.instanceOwned ? path : []);
    assignmentByElementId.set(elementId, { layerIdentity, layerName: membership.layerName, explicit: membership.explicit === true });
  };
  for (const [elementId, membership] of root?.membershipsByElementId ?? []) assign(elementId, rootDocumentId, membership, []);
  const drawableIds = new Set(elements.filter(element => !evaluation.calculationOnlyElementIds?.has(element.id)&&!isContainerElement(element) && !runtimeOnlyElementTypes.has(element.type)).map(element => element.id));
  const unmappedModuleDrawableIds = new Set<ElementId>();
  for (const [elementId, origin] of materialization?.originByRuntimeElementId ?? []) {
    if (evaluation.calculationOnlyElementIds?.has(elementId)||(origin.kind !== "moduleBody" && origin.kind !== "moduleInstance") || !origin.sourceStatementId) continue;
    const docId = String(origin.sourceDocumentId ?? materialization?.rootDocumentId ?? rootDocumentId);
    const membership = memberships.get(sourceKey(docId, origin.sourceStatementId));
    const path = origin.runtimeInstancePath ?? origin.instancePath ?? [];
    if (membership) assign(elementId, docId, membership, origin.kind === "moduleInstance" ? path.slice(0, -1) : path);
    else if (origin.kind === "moduleBody" && drawableIds.has(elementId)) unmappedModuleDrawableIds.add(elementId);
  }
  for(const element of elements){
    if(evaluation.calculationOnlyElementIds?.has(element.id))continue;
    const layer=element.effectiveApplyLayer;
    if(!layer)continue;
    const documentId=layer.layerDocumentId??rootDocumentId;
    if(layer.layerIdentity!==DEFAULT_SOURCE_LAYER_ID&&!declarations.has(sourceKey(documentId,layer.layerIdentity))){
      unmappedModuleDrawableIds.add(element.id);continue;
    }
    assign(element.id,documentId,{layerIdentity:layer.layerIdentity,layerName:layer.layerName,explicit:true},layer.ownerInstancePath);
  }
  const generatedTemplateById = runtimeTemplateIdsByGeneratedId(evaluation.forGroupGeneratedRows);
  for (const [generatedId, templateId] of generatedTemplateById) {
    if (unmappedModuleDrawableIds.has(templateId)) unmappedModuleDrawableIds.add(generatedId);
  }
  const effective = projectEffectiveDrawableLayers({ elements, assignmentByElementId, generatedTemplateById,calculationOnlyElementIds:evaluation.calculationOnlyElementIds });
  return {
    ...resolveCanvasLayerRows([...rows.values()],namedVisibility,viewOverrides),
    layerIdByElementId: new Map([...effective].map(([id, layer]) => [id, layer.layerIdentity])),
    unmappedModuleDrawableIds,
    ...(evaluation.calculationOnlyElementIds ? { calculationOnlyElementIds: evaluation.calculationOnlyElementIds } : {})
  };
};

// Shared view-only resolution. Source/default baselines are supplied by the
// caller; the panel does not grant or modify any formal output membership.
export const resolveCanvasLayerRows = (
  rows: readonly CanvasLayerRow[],
  namedVisibility: ReadonlyMap<string,boolean>,
  viewOverrides?: ReadonlyMap<string,CanvasLayerViewOverride>,
  editableName: (name:string)=>boolean = isDslNamedLayerVisibilityName
): Pick<CanvasLayerPresentation,'layers'|'namedGroups'|'hiddenLayerIds'|'viewOverrides'> => {
  const rowsByName = new Map<string, CanvasLayerRow[]>();
  const appliedViewOverrides = new Map<string, CanvasLayerViewOverride>();
  for (const row of rows) {
    const baseline = canvasLayerSourceDefault(row);
    const override = viewOverrides?.get(row.id);
    if (typeof baseline === "boolean" && override?.sourceVisible === baseline && override.visible !== baseline) {
      row.viewVisible = override.visible;
      row.hasViewOverride = true;
      appliedViewOverrides.set(row.id, override);
    } else {
      row.viewVisible = baseline;
      delete row.hasViewOverride;
    }
    if (row.isDefault) continue;
    const group = rowsByName.get(row.name);
    if (group) group.push(row);
    else rowsByName.set(row.name, [row]);
  }
  for (const name of namedVisibility.keys()) {
    if (!rowsByName.has(name)) rowsByName.set(name, []);
  }
  const namedGroups: CanvasNamedLayerGroup[] = [...rowsByName].map(([name, members]) => {
    const setting = namedVisibility.get(name);
    const values = new Set(members.map(row => row.viewVisible)
      .filter(value => !viewOverrides || typeof value === "boolean"));
    const state = members.length === 0 && setting !== undefined ? (setting ? "on" : "off")
      : values.size > 1 ? "mixed" : values.has(true) ? "on" : values.has(false) ? "off" : "unavailable";
    return { name, rows: members, state, editableName: editableName(name), ...(setting === undefined ? {} : { setting }) };
  });
  return {
    layers: [...rows],
    namedGroups,
    ...(viewOverrides ? { viewOverrides: appliedViewOverrides } : {}),
    hiddenLayerIds: new Set(rows.filter(row => row.viewVisible === false)
      .map(row => row.id))
  };
};

export const canvasLayerVisibleElementIds = (
  elementIds: ReadonlySet<ElementId>,
  presentation?: CanvasLayerPresentation
): Set<ElementId> => {
  if (!presentation) return new Set(elementIds);
  return new Set([...elementIds].filter((elementId) => {
    if (presentation.unmappedModuleDrawableIds.has(elementId) || presentation.calculationOnlyElementIds?.has(elementId)) return false;
    const layerId = presentation.layerIdByElementId.get(elementId);
    return layerId === undefined || !presentation.hiddenLayerIds.has(layerId);
  }));
};
