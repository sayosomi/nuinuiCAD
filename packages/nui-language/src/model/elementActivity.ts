import { runtimeElementPublicationContracts } from "./runtimeElementPublication";
import type { OrderedStyleContribution } from "./cadDocumentTypes";
import type { ExampleDrawingStyleContext } from "./cadDocumentTypes";
import type {
  CadElementType,
  DrawingModifierBackground,
  DrawingModifierDefinition,
  DrawingModifierFill,
  DrawingModifierProperties,
  DrawingModifierPaintReads,
  DrawingModifierScalarSources,
  DrawingModifierStroke,
  ElementId
} from "../types/geometry";
import { isContainerElementType, runtimeAncestors } from "./containers";
import type {
  DrawingModifierPropertyWinner,
  EffectiveDrawingModifierResolution
} from "./drawingModifierInspection";

export type ElementActivity = "visible" | "hidden" | "disabled";

export const elementActivityValues = ["visible", "hidden", "disabled"] as const;

type ActivityElement = {
  id: ElementId;
  type: string;
  activity: ElementActivity;
  enabled?: boolean;
  visible?: boolean;
  modifierNames?: readonly string[];
  modifierSourceIdentities?: readonly string[];
  orderedStyleContributions?: readonly OrderedStyleContribution[];
  exampleDrawingStyle?: ExampleDrawingStyleContext;
  parentGroupId?: ElementId;
};

export type EffectiveElementActivity = {
  activity: ElementActivity;
  hiddenByElementId?: ElementId;
  disabledByElementId?: ElementId;
};

export type EffectiveDrawingModifierRuntime = {
  resolution: EffectiveDrawingModifierResolution;
  scalarSources: DrawingModifierScalarSources;
  paintReads: DrawingModifierPaintReads;
  /** Nearest-first preceding dynamic strokes; a scalar none may skip to these. */
  previousColorPaints?: readonly {
    cell: NonNullable<DrawingModifierPaintReads["color"]>;
    winner: DrawingModifierPropertyWinner | null;
  }[];
  colorBaseWinner: DrawingModifierPropertyWinner | null;
  activity: EffectiveElementActivity;
  hasModifier: boolean;
};

export const activityAllowsEvaluation = (activity: ElementActivity) => activity !== "disabled";

export const activityAllowsDrawing = (activity: ElementActivity) => activity === "visible";

const modifierOwnersFor = <T extends ActivityElement>(
  element: T,
  byId: ReadonlyMap<ElementId, T>
): T[] => {
  const owners: T[] = [element];
  for (const parent of runtimeAncestors(byId, element)) {
    if (!isContainerElementType(parent.type)) break;
    owners.push(parent);
  }
  return owners.reverse();
};

const defaultDrawingModifierProperties: Required<Pick<DrawingModifierStroke, "widthPx" | "style" | "color">> = {
  widthPx: 1,
  style: "solid",
  color: { kind: "themeRole", role: "foreground" }
};

const copyDrawingModifierStroke = (stroke: DrawingModifierStroke): DrawingModifierStroke => ({
  ...stroke,
  color: { ...stroke.color }
});

type ModifierPropertyContribution<K extends keyof DrawingModifierProperties> = {
  value: NonNullable<DrawingModifierProperties[K]>;
};

type ModifierContribution = {
  visible?: ModifierPropertyContribution<"visible">;
  widthPx?: ModifierPropertyContribution<"widthPx">;
  lineType?: ModifierPropertyContribution<"lineType">;
  color?: ModifierPropertyContribution<"color">;
  fill?: ModifierPropertyContribution<"fill">;
  fillOpacity?: ModifierPropertyContribution<"fillOpacity">;
  background?: ModifierPropertyContribution<"background">;
};

const modifierContributionFor = (modifier: DrawingModifierDefinition): ModifierContribution => {
  const property = <K extends keyof DrawingModifierProperties>(
    key: K
  ): ModifierPropertyContribution<K> | undefined => {
    const commonValue = modifier[key];
    if (commonValue === undefined) return undefined;
    return { value: commonValue as NonNullable<DrawingModifierProperties[K]> };
  };
  return {
    visible: property("visible"),
    widthPx: property("widthPx"),
    lineType: property("lineType"),
    color: property("color"),
    fill: property("fill"),
    fillOpacity: property("fillOpacity"),
    background: property("background")
  };
};

const winnerFor = (ownerElementId: ElementId, modifier: DrawingModifierDefinition): DrawingModifierPropertyWinner => ({
  ownerElementId,
  modifierName: modifier.name,
  ...(modifier.sourceIdentity ? { modifierSourceIdentity: modifier.sourceIdentity } : {})
});

/**
 * Single shared resolution pass for effective Style state,
 * stroke properties, and winner-only provenance. Existing activity/stroke APIs
 * project from this result so observability cannot drift from their precedence.
 */
export const effectiveDrawingModifierRuntimeById = <T extends ActivityElement>(
  elements: readonly T[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
): ReadonlyMap<ElementId, EffectiveDrawingModifierRuntime> => {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const modifierByName = new Map(drawingModifiers.filter(modifier => !modifier.sourceIdentity).map(modifier => [modifier.name, modifier]));
  const modifierById = new Map(drawingModifiers.flatMap(modifier => modifier.sourceIdentity
    ? [[modifier.sourceIdentity, modifier] as const] : []));
  const directCache = new Map<ElementId, EffectiveElementActivity>();
  const runtime = new Map<ElementId, EffectiveDrawingModifierRuntime>();

  const resolveDirectActivity = (element: T, visiting = new Set<ElementId>()): EffectiveElementActivity => {
    const cached = directCache.get(element.id);
    if (cached) return cached;

    if (!visiting.add(element.id)) return { activity: "visible" };
    const ownEnabled = element.enabled ?? element.activity !== "disabled";
    const ownVisible = element.visible ?? element.activity === "visible";
    const parent = element.parentGroupId ? byId.get(element.parentGroupId) : undefined;
    const parentActivity = parent && isContainerElementType(parent.type)
      ? resolveDirectActivity(parent, visiting)
      : undefined;

    // Direct computation gates are resolved before presentation. An ancestor
    // hard gate wins and a child cannot override it.
    const resolved = parentActivity?.activity === "disabled"
      ? { activity: "disabled" as const, disabledByElementId: parentActivity.disabledByElementId }
      : !ownEnabled
        ? { activity: "disabled" as const, disabledByElementId: element.id }
        : parentActivity?.activity === "hidden"
          ? { activity: "hidden" as const, hiddenByElementId: parentActivity.hiddenByElementId }
          : !ownVisible
            ? { activity: "hidden" as const, hiddenByElementId: element.id }
            : { activity: "visible" as const };
    visiting.delete(element.id);
    directCache.set(element.id, resolved);
    return resolved;
  };

  for (const element of elements) {
    const exampleStyle = element.exampleDrawingStyle;
    let hasModifier = Boolean(exampleStyle);
    let styleVisible = true;
    let visibleWinner: DrawingModifierPropertyWinner | null = null;
    let widthPx = defaultDrawingModifierProperties.widthPx;
    let widthPxWinner: DrawingModifierPropertyWinner | null = null;
    let style = defaultDrawingModifierProperties.style;
    let styleWinner: DrawingModifierPropertyWinner | null = null;
    let color = exampleStyle
      ? { kind: "themeRole" as const, role: "muted" as const }
      : { ...defaultDrawingModifierProperties.color };
    let colorWinner: DrawingModifierPropertyWinner | null = null;
    let colorBaseWinner: DrawingModifierPropertyWinner | null = null;
    let previousColorPaints: NonNullable<EffectiveDrawingModifierRuntime["previousColorPaints"]>[number][] | undefined;
    let fill: DrawingModifierFill | null = null;
    let fillWinner: DrawingModifierPropertyWinner | null = null;
    let fillOpacity = 1;
    let fillOpacityWinner: DrawingModifierPropertyWinner | null = null;
    let background: DrawingModifierBackground = { kind: "none" };
    let backgroundWinner: DrawingModifierPropertyWinner | null = null;
    const scalarSources: DrawingModifierScalarSources = {};
    const paintReads: DrawingModifierPaintReads = {};

    const apply = (modifier: DrawingModifierDefinition, winner: DrawingModifierPropertyWinner) => {
      hasModifier = true;
      const contribution = modifierContributionFor(modifier);
      if (contribution.visible) {
        styleVisible = contribution.visible.value;
        visibleWinner = winner;
      }
      if (contribution.widthPx) {
        widthPx = contribution.widthPx.value;
        widthPxWinner = winner;
        const scalarSource = modifier.scalarSources?.widthPx;
        if (scalarSource) scalarSources.widthPx = scalarSource;
        else delete scalarSources.widthPx;
      }
      if (contribution.lineType) {
        style = contribution.lineType.value;
        styleWinner = winner;
      }
      const colorRead = modifier.paintReads?.color;
      const fillRead = modifier.paintReads?.fill;
      if (colorRead) {
        if (colorRead.read.kind === "geometryProperty") {
          previousColorPaints = undefined;
        } else if (paintReads.color) {
          (previousColorPaints ??= []).push({ cell: paintReads.color, winner: colorWinner });
        }
        paintReads.color = colorRead;
        colorWinner = winner;
      } else if (contribution.color) {
        delete paintReads.color;
        previousColorPaints = undefined;
        color = { ...contribution.color.value };
        colorWinner = winner;
        colorBaseWinner = winner;
        const scalarSource = modifier.scalarSources?.color;
        if (scalarSource) scalarSources.color = scalarSource;
        else delete scalarSources.color;
      }
      if (fillRead) {
        paintReads.fill = fillRead;
        // An invalid selected scalar paint cannot fall back to inherited paint.
        if (fillRead.read.kind !== "geometryProperty") fill = null;
        fillWinner = winner;
        delete scalarSources.fill;
      } else if (contribution.fill) {
        delete paintReads.fill;
        fill = contribution.fill.value ? { ...contribution.fill.value } : null;
        fillWinner = winner;
        const scalarSource = modifier.scalarSources?.fill;
        if (scalarSource) scalarSources.fill = scalarSource;
        else delete scalarSources.fill;
      }
      if (contribution.background) {
        background = { ...contribution.background.value };
        backgroundWinner = winner;
        const scalarSource = modifier.scalarSources?.background;
        if (scalarSource) scalarSources.background = scalarSource;
        else delete scalarSources.background;
      }
      if (contribution.fillOpacity) {
        fillOpacity = contribution.fillOpacity.value;
        fillOpacityWinner = winner;
        const scalarSource = modifier.scalarSources?.fillOpacity;
        if (scalarSource) scalarSources.fillOpacity = scalarSource;
        else delete scalarSources.fillOpacity;
      }
    };

    if (exampleStyle) {
      for (const identity of exampleStyle.modifierSourceIdentities) {
        const modifier = modifierById.get(identity);
        if (modifier) apply(modifier, { ownerExampleSourceIdentity: exampleStyle.sourceIdentity,
          modifierName: modifier.name, modifierSourceIdentity: identity });
      }
    }
    if(element.orderedStyleContributions){
      for(const entry of element.orderedStyleContributions){
        const modifier=modifierById.get(entry.modifierSourceIdentity);
        if(modifier)apply(modifier,winnerFor(entry.ownerElementId,modifier));
      }
    } else for (const owner of modifierOwnersFor(element, byId)) {
      const bindings = owner.modifierSourceIdentities;
      for (const key of bindings ?? owner.modifierNames ?? []) {
        const modifier = (bindings ? modifierById : modifierByName).get(key);
        if (modifier) apply(modifier, winnerFor(owner.id, modifier));
      }
    }

    const directActivity = resolveDirectActivity(element);
    const activity = directActivity;
    const styleCanWinVisibility = directActivity.activity === "visible";
    const effectiveVisible = styleCanWinVisibility ? styleVisible : false;

    runtime.set(element.id, {
      scalarSources,
      paintReads,
      ...(previousColorPaints ? { previousColorPaints: previousColorPaints.reverse() } : {}),
      colorBaseWinner,
      hasModifier,
      activity,
      resolution: {
        visible: { value: effectiveVisible, winner: styleCanWinVisibility ? visibleWinner : null },
        widthPx: { value: widthPx, winner: widthPxWinner },
        lineType: { value: style, winner: styleWinner },
        color: { value: { ...color }, winner: colorWinner },
        fill: { value: fill, winner: fillWinner },
        fillOpacity: { value: fillOpacity, winner: fillOpacityWinner },
        background: { value: background, winner: backgroundWinner }
      }
    });
  }

  return runtime;
};

export const effectiveDrawingModifierResolutionsByRuntime = (
  runtime: ReadonlyMap<ElementId, EffectiveDrawingModifierRuntime>
): ReadonlyMap<ElementId, EffectiveDrawingModifierResolution> =>
  new Map(Array.from(runtime, ([elementId, resolved]) => [elementId, resolved.resolution] as const));

export const effectiveDrawingModifierResolutionById = <T extends ActivityElement>(
  elements: readonly T[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
): ReadonlyMap<ElementId, EffectiveDrawingModifierResolution> =>
  effectiveDrawingModifierResolutionsByRuntime(
    effectiveDrawingModifierRuntimeById(elements, drawingModifiers)
  );

export const effectiveDrawingModifierStrokeByRuntime = (
  runtime: ReadonlyMap<ElementId, EffectiveDrawingModifierRuntime>
): ReadonlyMap<ElementId, DrawingModifierStroke> => {
  const effectiveStrokes = new Map<ElementId, DrawingModifierStroke>();
  for (const [elementId, resolved] of runtime) {
    if (!resolved.hasModifier) continue;
    effectiveStrokes.set(elementId, copyDrawingModifierStroke({
      widthPx: resolved.resolution.widthPx.value,
      style: resolved.resolution.lineType.value,
      color: resolved.resolution.color.value
    }));
  }
  return effectiveStrokes;
};

/**
 * Resolves the split drawing properties through the same owner and Style
 * cascade used by presentation. Visibility is independent: a visible-only
 * contribution does not clear width/lineType/color inherited earlier.
 */
export const effectiveDrawingModifierStrokeById = <T extends ActivityElement>(
  elements: readonly T[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
): ReadonlyMap<ElementId, DrawingModifierStroke> =>
  effectiveDrawingModifierStrokeByRuntime(
    effectiveDrawingModifierRuntimeById(elements, drawingModifiers)
  );

/**
 * Types whose evaluator never assigns computedGeometry under their own
 * element id: edge/extendTrim/move/symmetricMove/pathReverse mutate a
 * referenced line's geometry in place instead. hidden && visible are
 * indistinguishable for these types; only disabled changes anything
 * observable. Also the single source of truth for "this element has no
 * user-facing name" - these five are always DSL bare statements with no name
 * slot at all (see dslConstructions.ts's "mutation" category).
 */
export const elementTypesWithoutOwnDrawableGeometry = new Set<CadElementType>(
  (Object.keys(runtimeElementPublicationContracts) as CadElementType[]).filter(type =>
    runtimeElementPublicationContracts[type].kind==="mutation")
);

export const elementTypeSupportsHiddenActivity = (elementType: CadElementType) =>
  isContainerElementType(elementType) || !elementTypesWithoutOwnDrawableGeometry.has(elementType);

export const nextElementActivity = (
  current: ElementActivity,
  elementType: CadElementType
): ElementActivity => {
  if (current === "visible") return elementTypeSupportsHiddenActivity(elementType) ? "hidden" : "disabled";
  if (current === "hidden") return "disabled";
  return "visible";
};

export const effectiveElementActivityByRuntime = (
  runtime: ReadonlyMap<ElementId, EffectiveDrawingModifierRuntime>
): ReadonlyMap<ElementId, EffectiveElementActivity> =>
  new Map(Array.from(runtime, ([elementId, resolved]) => [elementId, resolved.activity] as const));

/**
 * Resolves element activity once per element. This is intentionally separate
 * from outline-fold state: collapsed groups affect the outline only, never
 * evaluation || drawing.
 */
export const effectiveElementActivityById = <T extends ActivityElement>(
  elements: readonly T[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
): ReadonlyMap<ElementId, EffectiveElementActivity> =>
  effectiveElementActivityByRuntime(
    effectiveDrawingModifierRuntimeById(elements, drawingModifiers)
  );

export const effectiveElementActivity = <T extends ActivityElement>(
  element: T,
  activities: ReadonlyMap<ElementId, EffectiveElementActivity>
) => activities.get(element.id) ?? { activity: element.activity };

export const effectiveDrawElementIds = <T extends ActivityElement>(
  elements: readonly T[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
) => {
  const activities = effectiveElementActivityById(elements, drawingModifiers);
  return new Set(elements.filter((element) =>
    activityAllowsDrawing(effectiveElementActivity(element, activities).activity)
  ).map((element) => element.id));
};

export const effectiveEvaluationElementIds = <T extends ActivityElement>(
  elements: readonly T[],
  drawingModifiers: readonly DrawingModifierDefinition[] = []
) => {
  const activities = effectiveElementActivityById(elements, drawingModifiers);
  return new Set(elements.filter((element) =>
    activityAllowsEvaluation(effectiveElementActivity(element, activities).activity)
  ).map((element) => element.id));
};
