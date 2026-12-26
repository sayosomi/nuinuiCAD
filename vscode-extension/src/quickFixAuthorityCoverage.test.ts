import { expect, it } from "vitest";
import {
  CONSTRUCTION_CATEGORY_MISMATCH_CODE, MISSING_DECLARED_TYPE_CODE,
  dslTypoSuggestionDiagnosticCodes, isDslTypoSuggestionDiagnosticCode,
  type DslTypoSuggestionDiagnosticCode, type NuiQuickFixPlan
} from "@nuinuicad/nui-language";

/** #2993: classify the canonical supported code families and plan kinds,
 * including the refusal case. New typo codes require a corresponding row,
 * independent of whether a candidate happens to be found in one fixture. */
type NativeCode = "invalid-choice-literal" | typeof MISSING_DECLARED_TYPE_CODE | typeof CONSTRUCTION_CATEGORY_MISMATCH_CODE;
type Coverage = {
  plan:NuiQuickFixPlan["kind"];
  presentation:"native"|"explicit-search";
  preferred:"if-unique"|"never";
  witness:string;
};
const typo = (witness:string):Coverage=>({plan:"typo-suggestion",presentation:"explicit-search",preferred:"never",witness});
const native = (plan:Coverage["plan"],preferred:Coverage["preferred"],witness:string):Coverage=>({plan,presentation:"native",preferred,witness});
const coverage = {
  "invalid-choice-literal":native("typed-variable","if-unique","choice replacement, one/multiple candidates and stale descriptor"),
  [MISSING_DECLARED_TYPE_CODE]:native("typed-variable","never","typed declaration insertion including empty range, edit snapshot validation"),
  [CONSTRUCTION_CATEGORY_MISMATCH_CODE]:native("construction-category","never","category edit determined by Core; current target category"),
  "unknown-dsl-keyword":typo("keyword candidate; source token"),
  "unknown-type":typo("type annotation candidate; source token"),
  "unknown-construction":typo("construction candidate; typed receiver"),
  "unknown-construction-argument":typo("construction parameter; typed signature"),
  "undefined-geometry-reference":typo("geometry candidate; visible scope"),
  "unresolved-transformation-target":typo("transformation target; exact referenced geometry"),
  "unresolved-transformation-stage":typo("transformation stage; exact enclosing owner"),
  "undefined-binding":typo("scalar binding; exact diagnostic occurrence"),
  "unknown-function":typo("builtin callable; exact authored name"),
  "unknown-function-argument":typo("builtin argument; current signature"),
  "module-unresolved-callee":typo("Module callee; single/saved graph owner"),
  "module-unknown-argument":typo("Module argument; current resolved callee")
} satisfies Record<NativeCode | DslTypoSuggestionDiagnosticCode,Coverage>;
const planAuthority = {
  "typed-variable":"Core descriptor with exact source snapshot; choice or declared-type command",
  "construction-category":"Core target category and exact edit plan",
  "typo-suggestion":"explicit selected search; session/compilation and candidate identity"
} satisfies Record<NuiQuickFixPlan["kind"],string>;
const required=[...dslTypoSuggestionDiagnosticCodes,"invalid-choice-literal",MISSING_DECLARED_TYPE_CODE,CONSTRUCTION_CATEGORY_MISMATCH_CODE] as const;
const missing=(candidate:Partial<Record<typeof required[number],Coverage>>)=>
  required.filter(code=>!candidate[code]?.witness.trim());

it("#2993 every supported source diagnostic code and Core plan kind is classified",()=>{
  expect(missing(coverage)).toEqual([]);
  expect(Object.keys(coverage).sort()).toEqual([...required].sort());
  expect(Object.keys(planAuthority).sort()).toEqual(["construction-category","typed-variable","typo-suggestion"]);
  for(const code of required){
    expect(coverage[code].presentation).toBe(isDslTypoSuggestionDiagnosticCode(code)?"explicit-search":"native");
  }
  for(const code of ["unassigned-geometry-reference","dependency-cycle","module-semantic-invalid","unused-import"]){
    expect(isDslTypoSuggestionDiagnosticCode(code)).toBe(false);
    expect(Object.hasOwn(coverage,code)).toBe(false);
  }
});

it("#2993 missing candidate-family coverage cannot pass",()=>{
  const omitted:Partial<typeof coverage>={...coverage};
  delete omitted["module-unknown-argument"];
  delete omitted["invalid-choice-literal"];
  expect(missing(omitted).sort()).toEqual(["invalid-choice-literal","module-unknown-argument"]);
});
