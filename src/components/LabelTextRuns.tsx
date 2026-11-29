import { resolveLogicalTextLayout } from "../geometry/textLayout";

const stableCoordinate = (value: number) => Math.round(value * 1e12) / 1e12;

type LabelTextRunsProps = {
  text: string;
  fontSize: number;
  x: number;
  y: number;
  anchor: "top-left" | "first-baseline";
  className?: string;
  fill?: string;
  fontFamily?: string;
  opacity?: number;
  pointerEvents?: "auto" | "none";
  transform?: string;
  dataOutputPreviewLayer?: string;
};

/** Draws the shared logical grapheme runs with explicit starts and baselines. */
export const LabelTextRuns = ({
  text,
  fontSize,
  x,
  y,
  anchor,
  className,
  fill,
  fontFamily,
  opacity,
  pointerEvents,
  transform,
  dataOutputPreviewLayer
}: LabelTextRunsProps) => {
  const layout = resolveLogicalTextLayout(text, fontSize);
  const firstBaselineY = layout.lines[0]?.baselineY ?? -0.8 * fontSize;

  return (
    <text
      x={x}
      y={y}
      className={className}
      fill={fill}
      fontFamily={fontFamily}
      fontSize={fontSize}
      style={{ fontSize }}
      dominantBaseline="alphabetic"
      xmlSpace="preserve"
      opacity={opacity}
      pointerEvents={pointerEvents}
      transform={transform}
      data-output-preview-layer={dataOutputPreviewLayer}
    >
      {layout.lines.map((line, lineIndex) => {
        const baselineY = anchor === "top-left"
          ? y - line.baselineY
          : y + firstBaselineY - line.baselineY;
        if (line.graphemeRuns.length === 0) {
          return <tspan key={`line-${lineIndex}`} x={stableCoordinate(x)} y={stableCoordinate(baselineY)} />;
        }
        return line.graphemeRuns.map((run, runIndex) => (
          <tspan
            key={`line-${lineIndex}-run-${runIndex}`}
            x={stableCoordinate(x + run.startX)}
            y={stableCoordinate(baselineY)}
            textLength={run.advance > 0 ? run.advance : undefined}
            lengthAdjust={run.advance > 0 ? "spacingAndGlyphs" : undefined}
          >
            {run.text}
          </tspan>
        ));
      })}
    </text>
  );
};
