import type {
  DrawingModifierDefinition,
  DrawingModifierProperties,
  OrderedStyleContribution
} from "./cadDocumentTypes";
import { drawingColor, drawingFill, isDrawingLineType } from "./drawingStyleValues";
import { effectiveDrawingModifierRuntimeById } from "./elementActivity";
import { orderPresentationContributions } from "./presentationContributionOrder";

// A renderer-independent adapter for the already authenticated concrete
// drawing roster. This is not a geometry membership or Source edit proof.
// Callers must verify application-to-occurrence identity before adapting it.
export type OccurrenceStyleDefinition = Readonly<{
  id: string;
  name: string;
  properties: unknown;
}>;
export type OccurrenceStyleApplication = Readonly<{
  site: string;
  style: string;
  instancePath: readonly string[];
  order: number;
}>;
export type OccurrenceStyleBody = Readonly<{
  id: string;
  type: string;
  instancePath: readonly string[];
  applications: readonly OccurrenceStyleApplication[];
}>;

// Visibility is presentation-only; it must never suppress native construction
// or change the canonical named drawing/Output membership.
// Unspecified (including optional undefined) leaves
// the previous property in place; explicit "none" clears paint.
export function occurrenceStyleProperties(input: unknown): DrawingModifierProperties | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) return undefined;
  const properties: DrawingModifierProperties = {};
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !["visible", "widthPx", "lineType", "color", "fill", "fillOpacity", "background"].includes(key)) return undefined;
    const slot = Object.getOwnPropertyDescriptor(input, key);
    if (!slot || !slot.enumerable || !("value" in slot)) return undefined;
    const value: unknown = slot.value;
    if (value === undefined) continue;
    switch (key) {
      case "visible":
        if(typeof value !== "boolean") return undefined;
        properties.visible = value;
        break;
      case "widthPx":
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
        properties.widthPx = value;
        break;
      case "fillOpacity":
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) return undefined;
        properties.fillOpacity = value;
        break;
      case "lineType":
        if (!isDrawingLineType(value)) return undefined;
        properties.lineType = value;
        break;
      case "color": {
        const color = typeof value === "string" ? drawingColor(value) : undefined;
        if (!color) return undefined;
        properties.color = color;
        break;
      }
      case "fill":
      case "background": {
        const paint = typeof value === "string" ? drawingFill(value) : undefined;
        if (!paint) return undefined;
        properties[key] = paint;
        break;
      }
      default: return undefined;
    }
  }
  return properties;
}

export function resolveOccurrenceStyles(
  bodies: readonly OccurrenceStyleBody[],
  styles: readonly OccurrenceStyleDefinition[]
) {
  const definitions: DrawingModifierDefinition[] = [];
  const knownStyles = new Set<string>();
  for (const style of styles) {
    if (!style.id || !style.name || knownStyles.has(style.id)) return undefined;
    const properties = occurrenceStyleProperties(style.properties);
    if (!properties) return undefined;
    knownStyles.add(style.id);
    definitions.push({ name: style.name, sourceIdentity: style.id, ...properties });
  }
  const knownBodies = new Set<string>();
  const elements = [];
  for (const body of bodies) {
    if (!body.id || knownBodies.has(body.id)) return undefined;
    knownBodies.add(body.id);
    const applications = [...body.applications];
    const sites = new Set<string>(), orders = new Set<string>();
    for (const application of applications) {
      const scope = JSON.stringify(application.instancePath);
      const site = JSON.stringify([scope, application.site]);
      const order = JSON.stringify([scope, application.order]);
      if (!application.site || !Number.isSafeInteger(application.order) || application.order < 0
        || !knownStyles.has(application.style) || sites.has(site) || orders.has(order)) return undefined;
      sites.add(site);
      orders.add(order);
    }
    if (!orderPresentationContributions(applications,body.instancePath,a=>a.instancePath,a=>a.order)) return undefined;
    const orderedStyleContributions: OrderedStyleContribution[] = applications.map(application => ({
      modifierSourceIdentity: application.style,
      ownerElementId: body.id,
      applyStatementId: application.site
    }));
    elements.push({id:body.id,type:body.type,activity:"visible" as const,orderedStyleContributions});
  }
  return effectiveDrawingModifierRuntimeById(elements, definitions);
}
