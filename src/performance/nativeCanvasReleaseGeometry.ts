import type { EvaluationResult } from "../types/geometry";
import type { NativeReleaseScenario } from "./nativeCanvasReleaseResult";
import type {
  NativeReleaseNumericArgumentDiagnostic,
  NativeReleaseNumericArgumentPair,
  NativeReleaseSourcePredicateDiagnostic,
  NativeReleaseSourcePredicateRejectionCondition
} from "./nativeCanvasReleaseTrace";

export const NATIVE_RELEASE_TARGETS = {
  coordinate: { elementPath: "Benchmark::DragPoint", pointerDeltaCssPx: { x: 12, y: 8 } },
  offset: { elementPath: "Benchmark::CurveEnd", pointerDeltaCssPx: { x: 12, y: 8 }, from: "DragPoint" },
  bezier: { elementPath: "Benchmark::DragCurve", pointerDeltaCssPx: { x: 12, y: -8 }, handleRole: "start" }
} as const;

export const nativeReleaseGeometry = (evaluation: EvaluationResult, scenario: NativeReleaseScenario) => {
  const name = NATIVE_RELEASE_TARGETS[scenario].elementPath.split("::").at(-1);
  const entries = [...evaluation.computedGeometry.entries()].filter(([, geometry]) => geometry.name === name);
  if (entries.length !== 1) return null;
  const [elementId, geometry] = entries[0]!;
  const position = scenario === "bezier"
    ? geometry.kind === "bezierCurve" ? geometry.segments[0]?.control1 : undefined
    : geometry.kind === "point" ? geometry : undefined;
  return position ? { elementId, position } : null;
};

const relevantArguments = {
  coordinate: /\b(point DragPoint\s*=\s*coordinate\(\s*x:\s*)([-\d.]+)(,\s*y:\s*)([-\d.]+)(,?)(\s*\))/,
  offset: /\b(point CurveEnd\s*=\s*offset\(\s*from:\s*DragPoint,\s*dx:\s*)([-\d.]+)(,\s*dy:\s*)([-\d.]+)(,?)(\s*\))/,
  bezier: /\b(curve DragCurve\s*=\s*bezier\(\s*start:\s*DragPoint,\s*end:\s*CurveEnd,\s*startAngle:\s*)([-\d.]+)(,\s*startLength:\s*)([-\d.]+)(,\s*endAngle:\s*[-\d.]+,\s*endLength:\s*)([-\d.]+)(,?)(\s*\))/
} as const;

const normalizeSource = (text: string) => text.replace(/\r\n/g, "\n");

const maskPermittedChanges = (
  text: string, pattern: RegExp, scenario: NativeReleaseScenario
): string => scenario === "bezier"
  ? text.replace(pattern, "$1<arg>$3<arg>$5$6$8")
  : text.replace(pattern, "$1<arg>$3<arg>$6");

const sourceChangeRejectionCondition = (
  original: string, candidate: string, scenario: NativeReleaseScenario
): NativeReleaseSourcePredicateRejectionCondition | null => {
  const before = normalizeSource(original);
  const after = normalizeSource(candidate);
  const pattern = relevantArguments[scenario];
  const left = pattern.exec(before);
  const right = pattern.exec(after);
  if (!left && !right) return "original-and-candidate-regex-mismatch";
  if (!left) return "original-regex-mismatch";
  if (!right) return "candidate-regex-mismatch";
  if (before === after) return "candidate-unchanged";

  const originalX = Number(left[2]);
  const originalY = Number(left[4]);
  const candidateX = Number(right[2]);
  const candidateY = Number(right[4]);
  if (!Number.isFinite(originalX) || !Number.isFinite(originalY) ||
      !Number.isFinite(candidateX) || !Number.isFinite(candidateY)) return "invalid-numeric-argument";
  if (originalX === candidateX && originalY === candidateY) {
    return "numeric-values-unchanged";
  }

  return maskPermittedChanges(before, pattern, scenario) === maskPermittedChanges(after, pattern, scenario)
    ? null
    : "masked-source-mismatch";
};

/** For checked-in synthetic fixtures, mask only the allowed values and their scenario-specific final comma. */
export const nativeReleaseSourceChangeIsIsolated = (
  original: string, candidate: string, scenario: NativeReleaseScenario
): boolean => sourceChangeRejectionCondition(original, candidate, scenario) === null;

/** Detailed source isolation evidence for a rejected synthetic smoke commit only. */
export const diagnoseNativeReleaseSourceChange = (
  original: string, candidate: string, scenario: NativeReleaseScenario
): NativeReleaseSourcePredicateDiagnostic => {
  const before = normalizeSource(original);
  const after = normalizeSource(candidate);
  const pattern = relevantArguments[scenario];
  const left = pattern.exec(before);
  const right = pattern.exec(after);
  const numericArgument = (raw: string): NativeReleaseNumericArgumentDiagnostic => {
    const parsed = Number(raw);
    const valid = Number.isFinite(parsed);
    return { raw, numericValue: valid ? parsed : null, valid };
  };
  const numericPair = (match: RegExpExecArray | null): NativeReleaseNumericArgumentPair => match
    ? [numericArgument(match[2]!), numericArgument(match[4]!)]
    : [null, null];
  const originalNumericArguments = numericPair(left);
  const candidateNumericArguments = numericPair(right);
  const numericValidationFailed = [...originalNumericArguments, ...candidateNumericArguments]
    .some(argument => argument !== null && !argument.valid);
  const originalMaskedSource = maskPermittedChanges(before, pattern, scenario);
  const candidateMaskedSource = maskPermittedChanges(after, pattern, scenario);
  const maskedSourcesEqual = originalMaskedSource === candidateMaskedSource;
  const candidateUnchanged = before === after;
  const predicateRejectionCondition = sourceChangeRejectionCondition(original, candidate, scenario);
  const numericValuesChanged = left && right && !numericValidationFailed
    ? Number(left[2]) !== Number(right[2]) || Number(left[4]) !== Number(right[4])
    : null;
  return {
    originalSource: original,
    candidateSource: candidate,
    originalRegexMatched: left !== null,
    candidateRegexMatched: right !== null,
    numericArguments: { original: originalNumericArguments, candidate: candidateNumericArguments },
    numericValidationPerformed: left !== null && right !== null,
    numericValidationFailed,
    numericValuesChanged,
    candidateUnchanged,
    originalMaskedSource,
    candidateMaskedSource,
    maskedSourcesEqual,
    predicateAccepted: predicateRejectionCondition === null,
    predicateRejectionCondition
  };
};
