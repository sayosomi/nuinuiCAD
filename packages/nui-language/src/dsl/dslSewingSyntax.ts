/** Source forms only. Defaults and numerical constraints belong to output planning. */
export const sewingKeywords = {
  panel: "panel", fabric: "fabric", assembly: "assembly", bothSides: "bothSides",
  piece: "piece", sew: "sew", dart: "dart", insert: "insert", free: "free",
  chamber: "chamber", attach: "attach", color: "color", texture: "texture",
} as const;

export type SewingOperation = keyof typeof sewingKeywords;

type Arguments = { required: string[]; optional?: string[] };
export const sewingArguments: Record<Exclude<SewingOperation, "bothSides" | "free">, Arguments> = {
  fabric: { required: ["weftDeg", "weftStiffness", "warpStiffness", "shearStiffness", "bend", "densityKgM2", "roughness"] },
  panel: { required: ["outline"], optional: ["marks", "symmetry"] },
  assembly: { required: ["fabric", "front"], optional: ["pitchMm"] },
  piece: { required: ["panel"], optional: ["fabric", "facing"] },
  sew: { required: ["a", "b"], optional: ["match", "toleranceMm", "bend", "ease"] },
  dart: { required: ["left", "right"], optional: ["toleranceMm", "bend"] },
  insert: { required: ["root", "into"], optional: ["center", "rangeMm", "width", "ease", "insetMm"] },
  chamber: { required: ["parts", "pressurePa"], optional: ["fill"] },
  attach: {
    required: ["part", "to", "join", "side", "direction", "rootAngleDeg", "bendLengthMm", "endAngleDeg", "bendProfile"],
  },
  color: { required: ["targets", "linearRGB"] },
  texture: { required: ["target", "source", "layers"], optional: ["order", "side"] },
};
