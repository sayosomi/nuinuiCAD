import { describe, expect, it } from "vitest";
import { configurableShortcutBindings, shortcutBindings } from "./shortcutDefaultBindings";

const bindingFor = (id: string) => shortcutBindings.find((binding) => binding.id === id);

describe("default shortcut bindings", () => {
  it("does not register retired Canvas edit bindings", () => {
    for (const id of ["normal.deleteSelectedElement", "normal.duplicateSelectedElement"]) {
      expect(bindingFor(id)).toBeUndefined();
      expect(configurableShortcutBindings.some(binding => binding.id === id)).toBe(false);
    }
  });

  it("does not return the retired browser image picker through any shortcut inventory", () => {
    expect(bindingFor("normal.addImage")).toBeUndefined();
    expect(shortcutBindings.map(binding => binding.commandId)).not.toContain("addImage");
    expect(configurableShortcutBindings.map(binding => binding.commandId)).not.toContain("addImage");
  });

  it("keeps parent-group selection configurable with no default chord", () => {
    const binding = bindingFor("normal.selectParentGroup");

    expect(binding).toMatchObject({
      id: "normal.selectParentGroup",
      scope: "normal",
      commandId: "selectParentGroup",
      defaultChords: [],
      configurable: true
    });
    expect(configurableShortcutBindings).toContainEqual(binding);
  });

  it("does not assign ArrowLeft to parent-group selection", () => {
    expect(bindingFor("normal.selectParentGroup")?.defaultChords).not.toContainEqual({
      key: "ArrowLeft",
      mod: false,
      alt: false,
      shift: false
    });
  });

  it("preserves the pick-scope ArrowLeft mapping", () => {
    expect(shortcutBindings
      .filter(({ scope, defaultChords }) => scope === "pick" && defaultChords.some(({ key }) => key === "ArrowLeft"))
      .map(({ commandId, defaultChords }) => ({ commandId, defaultChords })))
      .toEqual([{
        commandId: "selectPreviousPickOption",
        defaultChords: [{ key: "ArrowLeft", mod: false, alt: false, shift: false }]
      }]);
  });

  it("leaves Canvas Zoom defaults to the native VS Code keybindings while preserving Reset", () => {
    const normalBindings = shortcutBindings.filter(({ scope }) => scope === "normal");
    const normalChords = normalBindings.flatMap(({ defaultChords }) => defaultChords.map(({ key }) => key));

    expect(bindingFor("normal.zoomInCanvas")?.defaultChords).toEqual([]);
    expect(bindingFor("normal.zoomOutCanvas")?.defaultChords).toEqual([]);
    expect(normalChords).not.toContain("+");
    expect(normalChords).not.toContain("=");
    expect(normalChords).not.toContain("-");
    expect(bindingFor("normal.resetCanvasView")?.defaultChords).toEqual([{
      key: "0",
      mod: false,
      alt: false,
      shift: false
    }]);
  });
});
