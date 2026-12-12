export type CanvasDisplayDefaults = {
  showCanvasPoints: boolean;
  showCanvasPointNames: boolean;
  showCanvasGeometryNames: boolean;
  showCanvasDirectionArrows: boolean;
};

export const DEFAULT_CANVAS_DISPLAY: Readonly<CanvasDisplayDefaults> = {
  showCanvasPoints: true,
  showCanvasPointNames: true,
  showCanvasGeometryNames: false,
  showCanvasDirectionArrows: false
};

export const canvasDisplayDefaultsDataAttribute = "data-nuinui-canvas-display-defaults";

export const resolveCanvasDisplayDefaults = (read: (setting: string) => unknown): CanvasDisplayDefaults => {
  const setting = (suffix: string, fallback: boolean): boolean => {
    const value = read(`nuinuiCAD.canvas.display.${suffix}`);
    return typeof value === "boolean" ? value : fallback;
  };
  return {
    showCanvasPoints: setting("showPoints", DEFAULT_CANVAS_DISPLAY.showCanvasPoints),
    showCanvasPointNames: setting("showPointNames", DEFAULT_CANVAS_DISPLAY.showCanvasPointNames),
    showCanvasGeometryNames: setting("showGeometryNames", DEFAULT_CANVAS_DISPLAY.showCanvasGeometryNames),
    showCanvasDirectionArrows: setting("showDirectionArrows", DEFAULT_CANVAS_DISPLAY.showCanvasDirectionArrows)
  };
};

// Four validated bits in this fixed order keep the HTML bootstrap inert.
export const encodeCanvasDisplayDefaults = ({
  showCanvasPoints, showCanvasPointNames, showCanvasGeometryNames, showCanvasDirectionArrows
}: CanvasDisplayDefaults): string => [showCanvasPoints, showCanvasPointNames, showCanvasGeometryNames, showCanvasDirectionArrows]
  .map(value => value ? "1" : "0").join("");

export const decodeCanvasDisplayDefaults = (value: unknown): CanvasDisplayDefaults | undefined => {
  if (typeof value !== "string" || value.length !== 4 || /[^01]/.test(value)) return undefined;
  return {
    showCanvasPoints: value[0] === "1",
    showCanvasPointNames: value[1] === "1",
    showCanvasGeometryNames: value[2] === "1",
    showCanvasDirectionArrows: value[3] === "1"
  };
};
