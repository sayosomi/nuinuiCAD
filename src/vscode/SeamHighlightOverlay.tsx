import { worldToScreen, type Viewport, type ViewportPoint, type ViewportSize } from "../geometry/viewport";
import type { SewingHighlight } from "./protocol";

function arrow(points: ViewportPoint[]) {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let distance = lengths.reduce((x, y) => x + y, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (length && distance <= length) {
      const a = points[i], b = points[i + 1], t = distance / length;
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI };
    }
    distance -= length;
  }
}

/** No selectable primitives or hit regions. Only captions move to
 * separate coincident cuts. All stations remain in pattern coordinates. */
export function SeamHighlightOverlay({ traces, viewport, size }: {
  traces: SewingHighlight["traces"]; viewport: Viewport; size: ViewportSize;
}) {
  const project = ([x, y]: [number, number]) => worldToScreen({ x, y }, size, viewport);
  const captions: ViewportPoint[] = [];
  return <svg aria-hidden="true" data-sewing-highlight="" width={size.width} height={size.height}
    style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
    {traces.map(({ role, label, paths, marks }, i) => {
      if (!paths.length) return null;
      const lines = paths.map(path => path.map(project));
      const start = lines[0][0], end = lines.at(-1)!.at(-1)!;
      const dashed = role === "b" || role === "host";
      const color = dashed ? "#c34f00" : "#007d79";
      const radius = dashed ? 4 : 7;
      const caption = { x: Math.max(8, Math.min(size.width - 8, start.x)), y: Math.max(18, start.y - 14) };
      while (captions.some(p => Math.abs(p.y - caption.y) < 16 && Math.abs(p.x - caption.x) < 140))
        caption.y += 17;
      captions.push(caption);
      return <g key={i} data-role={role} stroke={color} strokeLinejoin="round" fill={color}>
        {lines.map((line, j) => {
          const direction = arrow(line);
          return <g key={j}>
            <polyline points={line.map(p => p.x + "," + p.y).join(" ")} fill="none"
              strokeWidth={dashed ? 3 : 5} strokeDasharray={dashed ? "8 5" : undefined} />
            {direction && <path d="M-6,-5 L5,0 L-6,5 L-3,0 Z" stroke="white"
              transform={'translate(' + direction.x + ' ' + direction.y + ') rotate(' + direction.angle + ')'} />}
          </g>;
        })}
        <circle cx={start.x} cy={start.y} r={radius} fill="white" strokeWidth={2.5} />
        <rect x={end.x - radius} y={end.y - radius} width={2 * radius} height={2 * radius} stroke="white" />
        {marks.map((mark, j) => {
          const p = project(mark);
          return <polygon key={j} stroke="white"
            points={[p.x, p.y - radius, p.x - radius, p.y + radius, p.x + radius, p.y + radius].join(" ")} />;
        })}
        <text x={caption.x} y={caption.y} textAnchor={caption.x > size.width / 2 ? "end" : "start"}
          fontSize={12} fontWeight={600} stroke="white" strokeWidth={3} paintOrder="stroke">
          {role + "  " + label}
        </text>
      </g>;
    })}
  </svg>;
}
