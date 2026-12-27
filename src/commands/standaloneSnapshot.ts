import { isAuthoredDslName, isAuthoredDrawableDeclarationName, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { CadElement, ComputedGeometry } from "../types/geometry";
import type { SourceLexicalCaption } from "../model/sourceLexicalCaptions";
import { canvasIdentityOwnerCaptionsFor } from "../model/referencePickPresentationPath";
import {
  finitePrimitive, finiteSnapshotElement, primitivesForGeometry, primitiveToElement,
  serializedPrimitiveLines, type GeometryPrimitive
} from "./bakeGeometry";

/** Input identity is opaque. The lexical owner captions supply names only. */
export type SnapshotShape = {
  id: string;
  name: string;
  ownerPath: readonly string[];
  geometry: ComputedGeometry;
};

export const snapshotShapesFor = (
  compiled: CompiledDslDocument, shapes: readonly ComputedGeometry[],
  authoritativeCaptions?: ReadonlyMap<string, readonly SourceLexicalCaption[]>,
  elements: readonly CadElement[] = compiled.document?.elements ?? []
): SnapshotShape[] => {
  const captions = authoritativeCaptions ?? canvasIdentityOwnerCaptionsFor(compiled);
  const names = new Map(elements.map(element => [element.id, element.name]));
  return shapes.map(geometry => ({
    id: geometry.elementId,
    name: names.get(geometry.elementId) ?? "",
    ownerPath: (captions?.get(geometry.elementId) ?? [])
      .filter(scope => scope.kind === "namespace" || scope.kind === "instance")
      .map(scope => scope.label),
    geometry
  }));
};

type NamedPrimitive = {
  name: string;
  ownerPath: readonly string[];
  primitive: GeometryPrimitive;
};

const baseName = (item: NamedPrimitive) =>
  isAuthoredDslName(item.name) ? item.name : item.primitive.kind === "bezier" ? "curve" : item.primitive.kind;

/** Inputs have already been ordered by opaque occurrence identity and segment
 * ordinal. Reserve all unique real declaration names before generated names. */
export const allocateSnapshotNames = (items: readonly NamedPrimitive[]): string[] => {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (isAuthoredDslName(item.name)) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
  }
  const used = new Set([...counts].filter(([name, count]) => count === 1 && isAuthoredDrawableDeclarationName(name)).map(([name]) => name));
  return items.map(item => {
    if (counts.get(item.name) === 1 && isAuthoredDrawableDeclarationName(item.name)) return item.name;
    const base = baseName(item);
    const owner = item.ownerPath.filter(isAuthoredDslName);
    const preferred = counts.has(item.name) && owner.length ? [...owner, base].join("_") : base;
    let candidate = preferred;
    for (let suffix = 2; used.has(candidate) || !isAuthoredDrawableDeclarationName(candidate); suffix++) candidate = `${preferred}_${suffix}`;
    used.add(candidate);
    return candidate;
  });
};

export type StandaloneSnapshotResult =
  | { status: "generated"; sourceText: string }
  | { status: "rejected"; targetId: string | null };

export const generateStandaloneSnapshot = (shapes: readonly SnapshotShape[]): StandaloneSnapshotResult => {
  if (!shapes.length || new Set(shapes.map(shape => shape.id)).size !== shapes.length) {
    return { status: "rejected", targetId: null };
  }
  const items: NamedPrimitive[] = [];
  for (const shape of [...shapes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const conversion = primitivesForGeometry(shape.geometry);
    if (conversion.status !== "ok" || conversion.primitives.some(primitive => !finitePrimitive(primitive))) {
      return { status: "rejected", targetId: shape.id };
    }
    for (const primitive of conversion.primitives) {
      items.push({ name: shape.name, ownerPath: shape.ownerPath, primitive });
    }
  }
  const names = allocateSnapshotNames(items);
  const lines = ["nui 1", ""];
  for (const [index, item] of items.entries()) {
    const element = primitiveToElement(item.primitive, `snapshot-${index}`, names[index]!);
    if (!finiteSnapshotElement(element)) return { status: "rejected", targetId: null };
    lines.push(...serializedPrimitiveLines(element, ""));
  }
  return { status: "generated", sourceText: lines.join("\n") + "\n" };
};
