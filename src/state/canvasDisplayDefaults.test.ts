import { describe, expect, it, vi } from "vitest";
import { decodeCanvasDisplayDefaults, encodeCanvasDisplayDefaults, resolveCanvasDisplayDefaults } from "./canvasDisplayDefaults";

const names = ["showPoints", "showPointNames", "showGeometryNames", "showDirectionArrows"];
const initial = [true, true, false, false];

describe("#2305 Canvas display bootstrap", () => {
  it("reads each exact VS Code key once, uses independent defaults and rejects invalid types per setting", () => {
    const read = vi.fn<(key: string) => unknown>(() => undefined);
    expect(encodeCanvasDisplayDefaults(resolveCanvasDisplayDefaults(read))).toBe("1100");
    expect(read.mock.calls).toEqual(names.map(name => [`nuinuiCAD.canvas.display.${name}`]));
    for (const [index, name] of names.entries()) {
      const bits = initial.map((flag, i) => i === index ? !flag : flag).map(Number).join("");
      expect(encodeCanvasDisplayDefaults(resolveCanvasDisplayDefaults(key =>
        key === `nuinuiCAD.canvas.display.${name}` ? !initial[index] : "false"
      ))).toBe(bits);
    }
  });

  it("can represent all four independent settings and rejects malformed bootstrap text", () => {
    for (let i = 0; i < 16; i++) {
      const bits = i.toString(2).padStart(4, "0");
      expect(encodeCanvasDisplayDefaults(decodeCanvasDisplayDefaults(bits)!)).toBe(bits);
    }
    for (const raw of [null, undefined, 1100, "", "101", "10010", "1010\n", "101x", '0011" onclick="a']) {
      expect(decodeCanvasDisplayDefaults(raw)).toBeUndefined();
    }
    expect(decodeCanvasDisplayDefaults("0011")).toEqual({
      showCanvasPoints: false, showCanvasPointNames: false, showCanvasGeometryNames: true, showCanvasDirectionArrows: true
    });
  });
});
