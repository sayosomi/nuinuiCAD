import { useEffect, useMemo, useRef, useState } from "react";
import { rankedReferenceSuggestions } from "../model/referenceSuggestions";
import type { CanvasPresentation } from "./canvasPresentation";
import {
  coordinatePointConversionBaseForInput,
  coordinatePointConversionReferenceSuggestions,
  type CoordinatePointConversionReferenceSuggestion,
  type CoordinatePointConversionSession
} from "../commands/coordinatePointConversionSession";

export type CoordinatePointConversionCommandLineProps = {
  session: CoordinatePointConversionSession;
  onQuery: (query: string) => void;
  onSelectBase: (key: string) => void;
  onStartPick: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  presentation?: CanvasPresentation;
};

const CoordinatePointConversionCommandLineBar = ({
  session,
  onQuery,
  onSelectBase,
  onStartPick,
  onConfirm,
  onCancel,
  presentation
}: CoordinatePointConversionCommandLineProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const suggestions = useMemo<CoordinatePointConversionReferenceSuggestion[]>(
    () => rankedReferenceSuggestions(
      coordinatePointConversionReferenceSuggestions(session),
      session.query,
      8
    ) as CoordinatePointConversionReferenceSuggestion[],
    [session]
  );
  const selectedSuggestionIndex = suggestions.length === 0
    ? 0
    : Math.min(activeSuggestionIndex, suggestions.length - 1);

  useEffect(() => {
    inputRef.current?.focus();
  }, [session.requestId]);

  const baseForCurrentInput = () => {
    const direct = coordinatePointConversionBaseForInput(session, session.query);
    if (direct) return direct.key;
    return suggestions[selectedSuggestionIndex]
      ? suggestions[selectedSuggestionIndex].baseKey
      : null;
  };

  const confirmCurrentInput = () => {
    const baseKey = baseForCurrentInput();
    if (!baseKey) return;
    onSelectBase(baseKey);
    onConfirm();
  };
  const title = presentation?.text(
    session.mode === "xy" ? "canvas.coordinateConversion.title.xy" : "canvas.coordinateConversion.title.angle",
    session.mode === "xy" ? "Convert Point to XY Offset" : "Convert Point to Angle-Distance Offset"
  ) ?? (session.mode === "xy" ? "Convert Point to XY Offset" : "Convert Point to Angle-Distance Offset");
  const status = session.targets.length === 1
    ? presentation?.text(
        "canvas.coordinateConversion.status.single",
        "1 target · choose one shared base point"
      ) ?? "1 target · choose one shared base point"
    : presentation?.text(
        "canvas.coordinateConversion.status.multiple",
        "{count} targets · choose one shared base point",
        { count: session.targets.length }
      ) ?? `${session.targets.length} targets · choose one shared base point`;

  return (
    <form
      className="command-line-bar"
      data-coordinate-point-conversion-bar="true"
      aria-label={title}
      onSubmit={(event) => {
        event.preventDefault();
        confirmCurrentInput();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
          return;
        }
        if (event.key === "ArrowDown" && suggestions.length > 0) {
          event.preventDefault();
          setActiveSuggestionIndex((index) => (index + 1) % suggestions.length);
          return;
        }
        if (event.key === "ArrowUp" && suggestions.length > 0) {
          event.preventDefault();
          setActiveSuggestionIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
        }
      }}
    >
      <div className="command-line-bar-meta">
        <span className="command-line-bar-title">
          {title}
        </span>
        <span className="command-line-bar-status" aria-live="polite">
          {status}
        </span>
      </div>
      <div className="command-line-bar-entry">
        <label htmlFor="coordinate-point-conversion-input">
          {presentation?.text("canvas.coordinateConversion.baseReference.label", "Base reference") ?? "Base reference"}
        </label>
        <div className="command-line-bar-entry-row">
          <div className="command-line-bar-input-wrap">
            <input
              id="coordinate-point-conversion-input"
              ref={inputRef}
              value={session.query}
              placeholder={presentation?.text(
                "canvas.coordinateConversion.baseReference.placeholder",
                "Base reference, e.g. Base"
              ) ?? "Base reference, e.g. Base"}
              aria-label={presentation?.text(
                "canvas.coordinateConversion.baseReference.ariaLabel",
                "Coordinate conversion base reference"
              ) ?? "Coordinate conversion base reference"}
              onChange={(event) => {
                setActiveSuggestionIndex(0);
                onQuery(event.target.value);
              }}
            />
            {suggestions.length > 0 ? (
              <ul
                className="command-line-suggestions"
                role="listbox"
                aria-label={presentation?.text(
                  "canvas.coordinateConversion.baseReference.suggestions",
                  "Coordinate conversion base suggestions"
                ) ?? "Coordinate conversion base suggestions"}
              >
                {suggestions.map((suggestion, index) => (
                  <li key={suggestion.pickRefKey}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={index === selectedSuggestionIndex}
                      className={index === selectedSuggestionIndex ? "active-suggestion" : undefined}
                      onMouseEnter={() => setActiveSuggestionIndex(index)}
                      onClick={() => {
                        onSelectBase(suggestion.baseKey);
                        inputRef.current?.focus();
                      }}
                    >
                      <span>{suggestion.displayLabel}</span>
                      <small>{suggestion.detail}</small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="command-line-bar-actions">
            <button type="button" onClick={onStartPick}>
              {presentation?.text("canvas.coordinateConversion.pickOnCanvas", "Canvasで選択") ?? "Canvasで選択"}
            </button>
            <button className="command-line-bar-confirm" type="submit">
              {presentation?.text("canvas.coordinateConversion.apply", "適用（Enter）") ?? "適用（Enter）"}
            </button>
            <button type="button" onClick={onCancel}>
              {presentation?.text("canvas.coordinateConversion.cancel", "キャンセル（Esc）") ?? "キャンセル（Esc）"}
            </button>
          </div>
        </div>
      </div>
      {session.error ? <p className="command-line-bar-error" role="alert">{session.error.message}</p> : null}
    </form>
  );
};

export const CommandLineBar = ({ coordinatePointConversion, presentation }: {
  coordinatePointConversion?: CoordinatePointConversionCommandLineProps;
  presentation?: CanvasPresentation;
}) => coordinatePointConversion
  ? <CoordinatePointConversionCommandLineBar {...coordinatePointConversion} presentation={presentation} />
  : null;
