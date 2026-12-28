import { runtimeDescendantIds } from "../model/containers";
import {
  compiledLayerAssignments,
  outputDrawableElementTypes,
  projectEffectiveDrawableLayers,
} from "../model/effectiveDrawableLayer";
import { effectiveElementActivityById } from "../model/elementActivity";
import { parseDslSourceReference } from "./dslReferenceTokens";
import type { CompiledDslDocument } from "./dslDocument";
import {
  selectGeometrySetTemplates,
  selectInstanceDeclarationTemplates,
} from "./geometrySetRuntimeSelection";
import type { SewingSource } from "./sewingBindings";
import { visitSewingOperands } from "./sewingLanguage";
import { resolveSourceLexicalPath, resolveSourceOutputLayerPath } from "./sourceLexicalNamespaceIndex";

/** Use the exact same drawable templates for Pick and texture export.
 * Module instances are materialized containers, not ordinary elements. */
export function sewingArtworkTemplates(
  compiled: CompiledDslDocument,
  owner: { statementId: string; statementIndex: number }
) {
  const source = compiled.statements[owner.statementIndex];
  if (!compiled.document || !compiled.statementMap) return;
  if (source.kind === "geometrySet") {
    const group = selectGeometrySetTemplates(compiled, {
      groupStatementId: owner.statementId,
      instancePath: [],
    });
    if (group.status !== "ready") return;
    return { geometrySet: group, templateIds: new Set(group.members.map((m) => m.templateElementId)) };
  }
  if (source.kind === "moduleInstance") {
    const instance = selectInstanceDeclarationTemplates(compiled, {
      instanceStatementId: owner.statementId,
      instancePath: [],
    });
    if (instance.status !== "ready") return;
    return { templateIds: new Set(instance.members.map((m) => m.templateElementId)) };
  }
  if (source.kind !== "group") return;
  const id =
    compiled.statementMap.elementIdByStatementIndex.get(owner.statementIndex) ??
    compiled.moduleMaterialization?.elementIdBySourceStatementIndex.get(owner.statementIndex);
  if (id) return { templateIds: new Set([id, ...runtimeDescendantIds(compiled.document.elements, id)]) };
}

/** Static template selection only. Export still checks evaluated
 * occurrences, effective paint and ordering of the finished artwork. */
export function texturePickNames(
  compiled: CompiledDslDocument,
  index: number,
  statement: SewingSource,
  role: "layers" | "order",
  allLayers: boolean,
  candidates: string[]
): string[] {
  const ns = compiled.sourceLexicalNamespace;
  const { document, statementMap } = compiled;
  if (!ns || !document || !statementMap) return [];
  const find = (name: string, layer = false) => {
    const parsed = parseDslSourceReference(name);
    if (
      parsed.kind !== "valid" ||
      parsed.reference.postfix?.length ||
      parsed.reference.property ||
      parsed.reference.occurrenceRange
    )
      return;
    const lookup = layer
      ? resolveSourceOutputLayerPath(ns, compiled.statements, index, parsed.reference.path).lookup
      : resolveSourceLexicalPath(ns, index, parsed.reference.path);
    return lookup.kind === "resolved" ? lookup.declaration : undefined;
  };
  const owner = find(statement.attrs.find((a) => a.key === "source")?.value ?? "");
  if (!owner) return [];
  const ids = sewingArtworkTemplates(compiled, owner)?.templateIds;
  if (!ids?.size) return [];
  const { elements } = document;
  const byId = new Map(elements.map((e) => [e.id, e]));
  const { assignmentByElementId, unmappedModuleDrawableIds } = compiledLayerAssignments(
    { ...compiled, document },
    byId
  );
  const memberships = projectEffectiveDrawableLayers({ elements, assignmentByElementId });
  const activity = effectiveElementActivityById(elements, document.modifiers);
  const ordinary = new Set<string>(),
    names = new Set<string>();
  if (role === "order")
    visitSewingOperands(statement, (value, _, field) => {
      if (field !== "layers") return;
      if (/^all\s/u.test(value)) names.add(value.slice(3).trim());
      else {
        const layer = find(value, true);
        if (layer) ordinary.add(layer.statementId);
      }
    });
  const selected = new Set<string>();
  for (const id of ids) {
    const element = byId.get(id),
      layer = memberships.get(id);
    if (
      !element ||
      !layer ||
      unmappedModuleDrawableIds.has(id) ||
      !outputDrawableElementTypes.has(element.type) ||
      element.type === "text" ||
      activity.get(id)?.activity !== "visible"
    )
      continue;
    if (role === "layers") {
      names.add(layer.layerName);
      if (!layer.ownerInstancePath?.length) ordinary.add(layer.layerIdentity);
    } else if (
      names.has(layer.layerName) ||
      (!layer.ownerInstancePath?.length && ordinary.has(layer.layerIdentity))
    )
      selected.add(id);
  }
  if (role === "order")
    return candidates.filter((text) => {
      const item = find(text);
      const id = item && statementMap.elementIdByStatementIndex.get(item.statementIndex);
      return !!id && selected.has(id);
    });
  if (allLayers) return [...names];
  const options = candidates.filter((text) => {
    const layer = find(text, true);
    return layer && ordinary.has(layer.statementId);
  });
  for (const name of names) if (!options.includes(name)) options.push("all " + name);
  return options;
}
