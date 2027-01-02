export type PairedNamedGeometry = Readonly<{ path: string; kind: "point" | "segment" | "bezier"; coordinates: readonly number[] }>;
export type PairedCanvasGeometry = Readonly<{ rows: readonly PairedNamedGeometry[]; transportRows: number; derivedRows: number }>;
