import { pairedStation } from "./sewingInsertRoots";
import type { Mount } from "./sewingInserts";
import type { Chain, resolveSeamPaths, seamGeometry } from "./sewingMeasurements";
import { gap, type Path, type XY } from "./sewingOutline";
import { attr, type Assembly, type Member } from "./sewingSource";

type Seam = Assembly["seams"][number];
type Geometry = ReturnType<typeof seamGeometry>;
type Resolved = ReturnType<typeof resolveSeamPaths>["resolved"];
export type SewingTrace = {
  role: "a" | "b" | "root" | "host";
  label: string;
  paths: XY[][];
  marks: XY[];
};

const label = (m: Member) => [m.piece.name, m.side, m.name].filter(Boolean).join(".");

// Arc lengths in the exchange format can differ slightly from sampled
// chord sums. Use the same proportional station metric as stationHits.
function clip(path: Path, from: number, to: number) {
  const { points, section } = path;
  if (from <= 0 && to >= section.lengthMm) return points;
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + gap(points[i - 1], points[i]));
  const scale = lengths.at(-1)! / section.lengthMm;
  const at = (s: number): XY => {
    if (s <= 0) return points[0];
    if (s >= section.lengthMm) return points.at(-1)!;
    const i = lengths.findIndex(d => d >= s * scale);
    const a = points[i - 1], b = points[i];
    const t = (s * scale - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  return [at(from), ...points.filter((_, i) => lengths[i] > from * scale && lengths[i] < to * scale), at(to)];
}

// Each section is a separate stroke. Never draw a connector across
// dart legs, symmetry axes or the gap between two source fragments.
function trace(geometry: Geometry, role: SewingTrace["role"], members: Member[], chain: Chain,
  marks: Member[], range?: XY, flip = false, inset?: XY[]): SewingTrace {
  const panel = geometry.panel(chain.piece);
  let offset = 0;
  const paths: XY[][] = [];
  for (const path of chain.paths) {
    const length = path.section.lengthMm;
    const from = range ? Math.max(0, range[0] - offset) : 0;
    const to = range ? Math.min(length, range[1] - offset) : length;
    offset += length;
    if (from >= to) continue;
    const points = inset ?? (chain.reverse ? clip(path, length - to, length - from) : clip(path, from, to));
    const source = points.map(p => panel.sourcePoint(path, p));
    paths.push(chain.reverse !== flip ? source.reverse() : source);
  }
  return {
    role, label: members.map(label).join(", "), paths: flip ? paths.reverse() : paths,
    marks: marks.map(m => {
      const member = members.find(section => section.side === m.side) ?? members[0];
      return panel.sourcePoint(geometry.path(member), geometry.mark(m).point);
    })
  };
}

export function seamTraces(geometry: Geometry, seam: Seam, resolved: Resolved) {
  const measured = resolved.get(seam)!;
  return (["a", "b"] as const).map((key, i) =>
    trace(geometry, key, seam[key], measured[key], seam.matches.map(pair => pair[i])));
}

export function insertTraces(geometry: Geometry, item: Assembly["inserts"][number], mount: Mount, resolved: Resolved) {
  const { root, into } = item;
  const { base, rangeMm, rootRef, inset } = mount;
  if (!("a" in into)) return [];
  const host = resolved.get(into)!;
  const [lo, hi] = rangeMm;
  const matches = into.matches.filter((_, i) => lo <= host.matchMm[i][0] && host.matchMm[i][0] <= hi);
  const traces = [
    trace(geometry, "host", into.a, host.a, matches.map(m => m[0]), rangeMm),
    trace(geometry, "host", into.b, host.b, matches.map(m => m[1]), [pairedStation(host, lo, 0), pairedStation(host, hi, 0)])
  ];
  if ("piece" in root) {
    traces.push(trace(geometry, "root", [root], { ...base, reverse: rootRef.reverse }, [], undefined, false, inset));
  } else {
    for (const seam of "fold" in root ? root.fold : [root]) {
      const sides = resolved.get(seam)!;
      for (const [i, key] of (["a", "b"] as const).entries()) {
        const side = sides[key];
        if (attr(item.source, "halfFold")) {
          const mid = side.length / 2;
          traces.push(trace(geometry, "root", seam[key], side, [], [0, mid], rootRef.reverse),
            trace(geometry, "root", seam[key], side, [], [mid, side.length], !rootRef.reverse));
        } else {
          traces.push(trace(geometry, "root", seam[key], side, seam.matches.map(m => m[i]), undefined, rootRef.reverse, inset));
        }
      }
    }
  }
  // Paint the thinner dashed host strokes last, including on coincident cuts.
  return [...traces.slice(2), ...traces.slice(0, 2)];
}
