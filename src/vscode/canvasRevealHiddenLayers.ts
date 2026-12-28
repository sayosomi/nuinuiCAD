import type { DslCanvasRevealHiddenLayer } from "@nuinuicad/nui-language";
import { canvasLayerSourceDefault, type CanvasLayerPresentation } from "../model/canvasLayerPresentation";

const maxRevealLayerWitnesses = 32;

/** Request-local projection for Reveal proofs; not a change to Canvas Layer state. */
export const canvasRevealWithoutLayerMask = (
  layers: CanvasLayerPresentation,
  unmask: ReadonlySet<string> = layers.hiddenLayerIds
): CanvasLayerPresentation => ({
  ...layers, hiddenLayerIds:new Set([...layers.hiddenLayerIds].filter(id=>!unmask.has(id)))
});

/**
 * Diagnose a failed Reveal without mutating visibility or evaluating anything
 * again. The caller's witness uses exactly the same current target and
 * geometry as Reveal. Return one sufficient set, not every alternative.
 */
export const canvasRevealHiddenLayers = (
  layers: CanvasLayerPresentation,
  canReveal: (candidate: CanvasLayerPresentation) => boolean
): readonly DslCanvasRevealHiddenLayer[] | undefined => {
  const hidden = [...layers.hiddenLayerIds];
  if (hidden.length === 0) return undefined;

  let enabled = new Set(hidden);
  let probes = 0;
  let exhausted = false;
  const test = (ids: ReadonlySet<string>) => {
    if (probes >= maxRevealLayerWitnesses) {
      exhausted = true;
      return false;
    }
    probes++;
    return canReveal(canvasRevealWithoutLayerMask(layers, ids));
  };
  if (!test(enabled)) return undefined;

  const without = (ids: readonly string[]) => {
    if (exhausted) return;
    const candidate = new Set(enabled);
    for (const id of ids) candidate.delete(id);
    if (test(candidate)) {
      enabled = candidate;
      return;
    }
    if (ids.length <= 1) return;
    const middle = Math.floor(ids.length / 2);
    without(ids.slice(0, middle));
    without(ids.slice(middle));
  };
  without(hidden);
  if (exhausted || enabled.size === 0) return undefined;

  const rows = layers.layers.filter(row => enabled.has(row.id));
  if (rows.length !== enabled.size || rows.some(row => !row.label) ||
      new Set(rows.map(row => row.label)).size !== rows.length) return undefined;
  const namedGroups = layers.namedGroups ?? [];
  return rows.map(row => {
    if (layers.viewOverrides) {
      // Canvas toggles no longer edit the controlling Boolean. Report the
      // exact display control proved by the current view, not a Source edit.
      const group = namedGroups.find(candidate => candidate.editableName && candidate.rows.includes(row));
      const control = typeof canvasLayerSourceDefault(row) === "boolean"
        ? row.sourceTarget ? { kind: "individual" as const, label: row.label }
          : group ? { kind: "named" as const, label: group.name } : undefined
        : undefined;
      return { id: row.id, label: row.label, ...(control ? { control } : {}) };
    }
    const named = namedGroups.find(group => group.setting === false && group.rows.some(member => member.id === row.id));
    // Removing a projected layer gate is not evidence for editing a Source
    // Boolean that could also change geometry, enablement or visibility.
    const independentLiteral = row.sourceControl?.kind === "literal";
    const editable = independentLiteral && row.sourceTarget && !row.sourceReadOnly && row.sourceVisible !== null;
    return {
      id: row.id,
      label: row.label,
      ...(named ? (named.editableName ? { control: { kind: "named" as const, label: named.name } } : {})
        : editable ? { control: { kind: "individual" as const, label: row.label } }
        : row.sourceControl && !independentLiteral ? { visibilityDependsOnBinding: true as const } : {})
    };
  });
};
