export type CanvasDisplayDefaults = {
  showCanvasPoints: boolean;
  showCanvasPointNames: boolean;
  showCanvasGeometryNames: boolean;
  showCanvasDirectionArrows: boolean;
  showCanvasFills: boolean;
};

export const DEFAULT_CANVAS_DISPLAY: Readonly<CanvasDisplayDefaults> = {
  showCanvasPoints: true,
  showCanvasPointNames: true,
  showCanvasGeometryNames: false,
  showCanvasDirectionArrows: false,
  showCanvasFills: true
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
    showCanvasDirectionArrows: setting("showDirectionArrows", DEFAULT_CANVAS_DISPLAY.showCanvasDirectionArrows),
    showCanvasFills: setting("showFills", DEFAULT_CANVAS_DISPLAY.showCanvasFills)
  };
};

// Append the fill bit; the original four keep their offset and old bootstraps still decode.
export const encodeCanvasDisplayDefaults = ({
  showCanvasPoints, showCanvasPointNames, showCanvasGeometryNames, showCanvasDirectionArrows, showCanvasFills
}: CanvasDisplayDefaults): string => [showCanvasPoints, showCanvasPointNames, showCanvasGeometryNames, showCanvasDirectionArrows, showCanvasFills]
  .map(value => value ? "1" : "0").join("");

export const decodeCanvasDisplayDefaults = (value: unknown): CanvasDisplayDefaults | undefined => {
  if (typeof value !== "string" || !/^[01]{4,5}$/.test(value)) return undefined;
  return {
    showCanvasPoints: value[0] === "1",
    showCanvasPointNames: value[1] === "1",
    showCanvasGeometryNames: value[2] === "1",
    showCanvasDirectionArrows: value[3] === "1",
    showCanvasFills: value[4] === undefined ? DEFAULT_CANVAS_DISPLAY.showCanvasFills : value[4] === "1"
  };
};
