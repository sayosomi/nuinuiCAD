/** Source forms only. Defaults and numerical constraints belong to output planning. */
export const sewingKeywords = {
  panel: "panel", fabric: "fabric", assembly: "assembly", bothSides: "bothSides",
  piece: "piece", sew: "sew", dart: "dart", insert: "insert", free: "free",
  tuck: "tuck", unfilled: "unfilled",
  chamber: "chamber", attach: "attach", color: "color", texture: "texture",
} as const;

export type SewingOperation = keyof typeof sewingKeywords;

export const isPanelGroup = (key: string): key is "outline" | "marks" | "internal" =>
  key === "outline" || key === "marks" || key === "internal";

// Only insert.root accepts forward(sew). The prefix also covers an
// unfinished operand in completion and keeps the identifier forward legal.
export const forwardRootPrefix = (value: string) => /^forward\s*\(\s*/u.exec(value)?.[0];

type Arguments = { required: string[]; optional?: string[] };
export const sewingArguments: Record<Exclude<SewingOperation, "bothSides" | "free">, Arguments> = {
  fabric: { required: ["weftDeg", "weftStiffness", "warpStiffness", "shearStiffness", "bend", "densityKgM2", "roughness"] },
  panel: { required: ["outline"], optional: ["marks", "symmetry", "internal"] },
  assembly: { required: ["fabric", "front"], optional: ["pitchMm"] },
  piece: { required: ["panel"], optional: ["fabric", "facing"] },
  sew: { required: ["a", "b"], optional: ["match", "toleranceMm", "bend", "ease"] },
  dart: { required: [], optional: ["left", "right", "diamond", "toleranceMm", "bend", "ease"] },
  unfilled: { required: ["parts"] },
  tuck: { required: ["edge", "stack", "tip", "layTo", "stayMm"] },
  insert: { required: ["root", "into"], optional: ["center", "rangeMm", "width", "ease", "insetMm", "halfFold", "slitStart"] },
  chamber: { required: ["parts", "pressurePa"], optional: ["fill"] },
  attach: {
    required: ["part", "to", "join", "side", "direction", "rootAngleDeg", "bendLengthMm", "endAngleDeg", "bendProfile"],
  },
  color: { required: ["targets", "linearRGB"] },
  texture: { required: ["target", "source", "layers"], optional: ["order", "side"] },
};
