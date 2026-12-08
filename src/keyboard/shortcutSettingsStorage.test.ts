import { afterEach, describe, expect, it } from "vitest";
import { loadShortcutSettings, normalizeShortcutSettings, saveShortcutSettings } from "./shortcutSettingsStorage";

const key = "nuinuiCAD.shortcutSettings.v1";
const chord = (key: string) => ({ key, mod: false, alt: false, shift: false });

describe("retired Inspector shortcut settings", () => {
  afterEach(() => window.localStorage.removeItem(key));

  it("retains the four authored retired IDs as unresolved without restoring or reassigning them", async () => {
    const inspector = [
      "normal.toggleInspectorPanel",
      "modeInvariant.toggleInspectorPanel",
      "normal.toggleElementInfoPanel",
      "modeInvariant.toggleElementInfoPanel"
    ].map((bindingId, i) => ({ bindingId, chords: [chord(["i", "k", "u", "o"][i]!)] }));
    const existing = { bindingId: "normal.addGroup", chords: [chord("b")] };
    const unknown = { bindingId: "normal.previousCustomEntry", chords: [chord("y")] };
    const prior = {
      version: 1, overrides: [
        ...inspector, existing,
        { bindingId: "global.enterElementListMode", chords: [chord("m")] },
        { bindingId: "global.focusElementSearch", chords: [chord("v")] }
      ], unresolvedOverrides: [unknown]
    };
    const normalized = normalizeShortcutSettings(prior);
    expect(normalized.overrides).toEqual([
      existing,
      { bindingId: "normal.focusSourceEditor", chords: [chord("m")] },
      { bindingId: "crossFocus.focusElementSearch", chords: [chord("v")] }
    ]);
    const unresolved = (settings: typeof normalized) => settings.unresolvedOverrides?.map(({ bindingId, chords }) => ({ bindingId, chords }));
    expect(unresolved(normalized)).toEqual([unknown, ...inspector]);

    window.localStorage.setItem(key, JSON.stringify(prior));
    const loaded = await loadShortcutSettings();
    expect(loaded.overrides).toEqual(normalized.overrides);
    expect(unresolved(loaded)).toEqual(unresolved(normalized));
    await saveShortcutSettings(loaded);
    const reopened = await loadShortcutSettings();
    expect(reopened.overrides).toEqual(normalized.overrides);
    expect(unresolved(reopened)).toEqual([unknown, ...inspector]);
    expect(JSON.parse(window.localStorage.getItem(key)!).overrides).toEqual(normalized.overrides);
  });
});
