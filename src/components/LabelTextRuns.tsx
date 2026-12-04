import { TEXT_LAYOUT_ASCENT_EM, TEXT_LAYOUT_LINE_HEIGHT_EM } from "../geometry/textLayout";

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

/** Positions complete lines while leaving glyph shaping and spacing to SVG. */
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
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const firstBaselineY = anchor === "top-left" ? y + TEXT_LAYOUT_ASCENT_EM * fontSize : y;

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
      {lines.map((line, index) => (
        <tspan key={index} x={stableCoordinate(x)} y={stableCoordinate(firstBaselineY + index * TEXT_LAYOUT_LINE_HEIGHT_EM * fontSize)}>
          {line}
        </tspan>
      ))}
    </text>
  );
};
