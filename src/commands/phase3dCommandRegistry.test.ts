import { describe, expect, it } from "vitest";
import { commands } from "./commands";
import { shortcutBindings } from "../keyboard/shortcutDefaultBindings";
import { commandIdForKeyboardEvent, sourceEditorShortcutBindings } from "../keyboard/shortcuts";

describe("Phase 3d Inspector command registry", () => {
  it("keeps the Inspector visibility command registered", () => {
    expect(commands).toHaveProperty("toggleInspectorPanel");
  });

  it("retires Inspector bindings without assigning normal e, j, P, Enter, or Escape", () => {
    expect(shortcutBindings.map((binding) => binding.scope)).not.toContain("inspector");
    for (const key of ["e", "j", "p", "Enter", "Escape"]) {
      expect(commandIdForKeyboardEvent(new KeyboardEvent("keydown", { key }))).toBeNull();
    }
    expect(commandIdForKeyboardEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }))).toBe("selectPreviousElement");
    expect(commandIdForKeyboardEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))).toBe("selectNextElement");
  });

  it("keeps the keyboard-first edit path in Source Editor scope", () => {
    const bindings = sourceEditorShortcutBindings();
    expect(bindings.find((binding) => binding.commandId === "stepSourceValueForward")?.chords)
      .toContainEqual({ key: "ArrowRight", mod: false, alt: true, shift: false });
    expect(bindings.find((binding) => binding.commandId === "stepSourceValueBackward")?.chords)
      .toContainEqual({ key: "ArrowLeft", mod: false, alt: true, shift: false });
    expect(bindings.find((binding) => binding.commandId === "startCanvasPickFromSourceSelection")?.chords)
      .toContainEqual({ key: "p", mod: true, alt: false, shift: true });
    expect(bindings.find((binding) => binding.commandId === "renameSelectedElement")?.chords)
      .toContainEqual({ key: "F2", mod: false, alt: false, shift: false });
  });

  it("keeps Enter for applying the selected pick candidate without a Mod+Enter finish chord", () => {
    expect(commandIdForKeyboardEvent(
      new KeyboardEvent("keydown", { key: "Enter", metaKey: true }),
      { isPickMode: true }
    )).toBeNull();
    expect(commandIdForKeyboardEvent(
      new KeyboardEvent("keydown", { key: "Enter" }),
      { isPickMode: true }
    )).toBe("applySelectedPickCandidate");
  });
});
