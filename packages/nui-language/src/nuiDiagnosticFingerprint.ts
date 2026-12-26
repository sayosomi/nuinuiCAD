import type { NuiDiagnosticPosition, NuiDiagnosticRange } from "./nuiDiagnostics";

/** Source diagnostic identity, independent of translated display text and
 * cursor selection. Editing must establish document/analysis authority
 * separately before asking the Core for a fresh plan. */
export type NuiDiagnosticFingerprint<Code extends string=string> = {
  source: "nuinuiCAD";
  code: Code;
  range: NuiDiagnosticRange;
};

const index = (value:unknown):value is number =>
  typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const position = (value:unknown):value is NuiDiagnosticPosition => {
  if(!value||typeof value!=="object")return false;
  const candidate=value as Partial<NuiDiagnosticPosition>;
  return index(candidate.line)&&index(candidate.character);
};
const compare = (left:NuiDiagnosticPosition,right:NuiDiagnosticPosition) =>
  left.line-right.line||left.character-right.character;

export const isNuiDiagnosticRange = (value:unknown):value is NuiDiagnosticRange=>{
  if(!value||typeof value!=="object")return false;
  const candidate=value as Partial<NuiDiagnosticRange>;
  return position(candidate.start)&&position(candidate.end)&&compare(candidate.start,candidate.end)<=0;
};

export const nuiDiagnosticFingerprintFor = <Code extends string>(
  value:unknown,
  acceptsCode:(code:string)=>code is Code
):NuiDiagnosticFingerprint<Code>|undefined=>{
  if(!value||typeof value!=="object")return undefined;
  const candidate=value as {source?:unknown;code?:unknown;range?:unknown};
  return candidate.source==="nuinuiCAD"&&typeof candidate.code==="string"&&acceptsCode(candidate.code)&&
    isNuiDiagnosticRange(candidate.range)
    ? {source:candidate.source,code:candidate.code,range:candidate.range}:undefined;
};

export const sameNuiDiagnosticFingerprint = (
  expected:NuiDiagnosticFingerprint,
  actual:{source?:unknown;code?:unknown;range?:unknown}
):boolean=>actual.source===expected.source&&actual.code===expected.code&&
  isNuiDiagnosticRange(expected.range)&&isNuiDiagnosticRange(actual.range)&&
  compare(expected.range.start,actual.range.start)===0&&compare(expected.range.end,actual.range.end)===0;

/** Inclusive cursor/selection overlap is not diagnostic identity. */
export const nuiDiagnosticRangesIntersect = (left:NuiDiagnosticRange,right:NuiDiagnosticRange):boolean=>
  isNuiDiagnosticRange(left)&&isNuiDiagnosticRange(right)&&
  compare(left.start,right.end)<=0&&compare(right.start,left.end)<=0;

export const nuiDiagnosticFingerprintKey=({source,code,range}:NuiDiagnosticFingerprint):string=>
  JSON.stringify([source,code,range.start.line,range.start.character,range.end.line,range.end.character]);
