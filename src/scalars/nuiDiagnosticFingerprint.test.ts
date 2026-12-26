import { expect,it } from "vitest";
import {
  isDslTypoSuggestionDiagnosticCode,isNuiDiagnosticRange,nuiDiagnosticFingerprintFor,
  nuiDiagnosticFingerprintKey,nuiDiagnosticRangesIntersect,sameNuiDiagnosticFingerprint
} from "@nuinuicad/nui-language";

const range={start:{line:2,character:5},end:{line:2,character:9}};
const payload={source:"nuinuiCAD",code:"undefined-binding",range,message:"Undefined binding 'name'."};
const fingerprint=nuiDiagnosticFingerprintFor(payload,isDslTypoSuggestionDiagnosticCode)!;

it("#2993 exact diagnostic identity is independent of language, not source/code/range",()=>{
  expect(fingerprint).toEqual({source:"nuinuiCAD",code:"undefined-binding",range});
  const localized={...payload,message:"未定義の変数"};
  expect(sameNuiDiagnosticFingerprint(fingerprint,localized)).toBe(true);
  expect(nuiDiagnosticFingerprintKey(fingerprint)).toBe(JSON.stringify(["nuinuiCAD","undefined-binding",2,5,2,9]));
  expect(sameNuiDiagnosticFingerprint(fingerprint,{...payload,source:"other"})).toBe(false);
  expect(sameNuiDiagnosticFingerprint(fingerprint,{...payload,code:"unknown-type"})).toBe(false);
  expect(sameNuiDiagnosticFingerprint(fingerprint,{...payload,range:{start:{line:2,character:6},end:{line:2,character:9}}})).toBe(false);
  expect(sameNuiDiagnosticFingerprint(fingerprint,{...payload,range:{start:{line:2,character:5},end:{line:2,character:10}}})).toBe(false);
  expect(nuiDiagnosticFingerprintFor({...payload,code:"dependency-cycle"},isDslTypoSuggestionDiagnosticCode)).toBeUndefined();
});

it("#2993 cursor overlap is not complete identity, malformed positions cannot match",()=>{
  const sameLineCursor={start:{line:2,character:6},end:{line:2,character:6}};
  expect(nuiDiagnosticRangesIntersect(range,sameLineCursor)).toBe(true);
  expect(sameNuiDiagnosticFingerprint(fingerprint,{...payload,range:sameLineCursor})).toBe(false);
  expect(nuiDiagnosticRangesIntersect(range,{start:{line:2,character:10},end:{line:2,character:10}})).toBe(false);
  expect(nuiDiagnosticRangesIntersect(range,{start:{line:2,character:9},end:{line:2,character:9}})).toBe(true);
  for(const invalid of [
    {start:{line:-1,character:5},end:{line:2,character:9}},
    {start:{line:2,character:9},end:{line:2,character:5}},
    {start:{line:2,character:5.5},end:{line:2,character:9}},
    {start:{line:2,character:5},end:{line:Infinity,character:9}},
    {start:{line:2,character:5},end:{line:2,character:Number.MAX_SAFE_INTEGER+1}}
  ]){
    expect(isNuiDiagnosticRange(invalid)).toBe(false);
    expect(nuiDiagnosticFingerprintFor({...payload,range:invalid},isDslTypoSuggestionDiagnosticCode)).toBeUndefined();
    expect(nuiDiagnosticRangesIntersect(range,invalid)).toBe(false);
  }
});
