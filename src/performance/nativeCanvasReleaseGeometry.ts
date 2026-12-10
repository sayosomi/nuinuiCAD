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
  coordinate: /\b(point DragPoint\s*=\s*coordinate\(\s*x:\s*)([-\d.]+)(,\s*y:\s*)([-\d.]+)(\s*\))/,
  offset: /\b(point CurveEnd\s*=\s*offset\(\s*from:\s*DragPoint,\s*dx:\s*)([-\d.]+)(,\s*dy:\s*)([-\d.]+)(\s*\))/,
  bezier: /\b(startAngle:\s*)([-\d.]+)(,\s*startLength:\s*)([-\d.]+)(,\s*endAngle:)/
} as const;

/** For the checked-in synthetic fixtures, mask only the two allowed numeric changes. */
export const nativeReleaseSourceChangeIsIsolated = (
  original: string, candidate: string, scenario: NativeReleaseScenario
): boolean => {
  const normalize = (text: string) => text.replace(/\r\n/g, "\n");
  const before = normalize(original);
  const after = normalize(candidate);
  const pattern = relevantArguments[scenario];
  const left = pattern.exec(before);
  const right = pattern.exec(after);
  if (!left || !right || before === after ||
      ![left[2], left[4], right[2], right[4]].every(value => Number.isFinite(Number(value)))) return false;
  return before.replace(pattern, "$1<arg>$3<arg>$5") === after.replace(pattern, "$1<arg>$3<arg>$5");
};

/** Detailed source isolation evidence for a rejected synthetic smoke commit only. */
export const diagnoseNativeReleaseSourceChange = (
  original: string, candidate: string, scenario: NativeReleaseScenario
): NativeReleaseSourcePredicateDiagnostic => {
  const normalize = (text: string) => text.replace(/\r\n/g, "\n");
  const before = normalize(original);
  const after = normalize(candidate);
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
  const originalMaskedSource = before.replace(pattern, "$1<arg>$3<arg>$5");
  const candidateMaskedSource = after.replace(pattern, "$1<arg>$3<arg>$5");
  const maskedSourcesEqual = originalMaskedSource === candidateMaskedSource;
  const candidateUnchanged = before === after;
  let predicateRejectionCondition: NativeReleaseSourcePredicateRejectionCondition | null = null;
  if (!left && !right) predicateRejectionCondition = "original-and-candidate-regex-mismatch";
  else if (!left) predicateRejectionCondition = "original-regex-mismatch";
  else if (!right) predicateRejectionCondition = "candidate-regex-mismatch";
  else if (candidateUnchanged) predicateRejectionCondition = "candidate-unchanged";
  else if (numericValidationFailed) predicateRejectionCondition = "invalid-numeric-argument";
  else if (!maskedSourcesEqual) predicateRejectionCondition = "masked-source-mismatch";
  return {
    originalSource: original,
    candidateSource: candidate,
    originalRegexMatched: left !== null,
    candidateRegexMatched: right !== null,
    numericArguments: { original: originalNumericArguments, candidate: candidateNumericArguments },
    numericValidationPerformed: left !== null && right !== null,
    numericValidationFailed,
    candidateUnchanged,
    originalMaskedSource,
    candidateMaskedSource,
    maskedSourcesEqual,
    predicateAccepted: predicateRejectionCondition === null,
    predicateRejectionCondition
  };
};
