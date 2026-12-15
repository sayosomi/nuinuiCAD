import { renderCanvasGeometry } from "../src/components/canvasRenderer";
import type { CanvasPaintOrder } from "../src/components/canvasDrawOrder";

type Args = Parameters<typeof renderCanvasGeometry>[0];

/** Low-level renderer fixtures supply their own list order explicitly.
 * Production tests with compiled geometry pass the authored/occurrence order.
 */
export const renderCanvasGeometryFixture = (args: Omit<Args, "drawingOrder"> & { drawingOrder?: CanvasPaintOrder }) => {
  const ids = [
    ...args.lines, ...(args.polylines ?? []), ...args.arcs, ...args.curves,
    ...args.offsetLines, ...(args.joinedPaths ?? []), ...(args.texts ?? []).map(label => label.text)
  ].map(geometry => geometry.elementId).concat([...(args.mirrorCopyPreviews?.keys() ?? [])]);
  renderCanvasGeometry({ ...args, drawingOrder: args.drawingOrder ?? {
    ids, rankById: new Map(ids.map((id, rank) => [id, rank]))
  } });
};
