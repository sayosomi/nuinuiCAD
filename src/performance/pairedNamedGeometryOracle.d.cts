import type { PairedNamedGeometry } from "./pairedCanvasGeometryContract";
export function verifyImportedPairGeometry(actual:readonly PairedNamedGeometry[],expected:readonly PairedNamedGeometry[]):string;
export function readPairedSourceOracle(path:string,sha256:string):{before:readonly PairedNamedGeometry[];after:readonly PairedNamedGeometry[]};
