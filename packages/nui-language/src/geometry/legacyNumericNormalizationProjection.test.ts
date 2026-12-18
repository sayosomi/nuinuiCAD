import { expect, it } from "vitest";
import { legacyNumericNormalizationProjection } from "./numericExpressions";

it("#2587 projects repeated actual replacement events and refuses unproven intervals", () => {
  const name = "長い測定対象点の名前で正規化して短くなる位置として選ぶ終点";
  const source = `3(step: 1) + distance(A, ${name}) + offset + distance(A, ${name}) + i`;
  const normalized = "3 + distance(freePoint-mxsikdti-1, point-2) + offset + distance(freePoint-mxsikdti-1, point-2) + i";
  const occurrences = [...source.matchAll(new RegExp(`A|${name}`, "g"))].map(match => ({
    start: match.index, end: match.index + match[0].length, token: match[0],
    elementId: match[0] === "A" ? "freePoint-mxsikdti-1" : "point-2"
  }));
  const project = legacyNumericNormalizationProjection(source, normalized, occurrences);
  expect(project?.({ start: source.length - 1, end: source.length })).toEqual({
    start: normalized.length - 1, end: normalized.length
  });
  expect(project?.({ start: 2, end: 6 })).toBeNull(); // inside the removed step suffix
  expect(project?.({ start: occurrences[1]!.start + 1, end: occurrences[1]!.end })).toBeNull();
  expect(legacyNumericNormalizationProjection(source, normalized, [...occurrences, {
    start: 2, end: 6, token: "step", elementId: "foreign"
  }])).toBeNull();
  expect(legacyNumericNormalizationProjection(source, normalized, occurrences.slice(0, -1))).toBeNull();
  expect(legacyNumericNormalizationProjection(source, normalized.replace("point-2", "foreign"), occurrences)).toBeNull();
});
