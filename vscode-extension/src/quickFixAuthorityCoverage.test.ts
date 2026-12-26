import { expect,it } from "vitest";
import { isDslTypoSuggestionDiagnosticCode,type NuiQuickFixPlan } from "@nuinuicad/nui-language";
import { quickFixCoverageFixtures,quickFixCoverageRequired,missingQuickFixCoverage,quickFixRequiredReceipts,missingQuickFixRouteCoverage } from "./quickFixAuthorityFixtures";

const planAuthority={
  "typed-variable":"Core descriptor with exact source snapshot; choice or declared-type command",
  "construction-category":"Core target category and exact edit plan",
  "typo-suggestion":"explicit selected search; session/compilation and candidate identity"
} satisfies Record<NuiQuickFixPlan["kind"],string>;

it("#2993 every supported code and Core plan has an executable coverage fixture or explicit authored exclusion",()=>{
  expect(Object.keys(quickFixCoverageFixtures).sort()).toEqual([...quickFixCoverageRequired].sort());
  expect(Object.keys(planAuthority).sort()).toEqual(["construction-category","typed-variable","typo-suggestion"]);
  for(const code of quickFixCoverageRequired){
    const fixture=quickFixCoverageFixtures[code];
    if(fixture.kind==="excluded"){
      expect(fixture.reason).toContain("not an authored nui1 transformation target");
      expect(fixture.source).toContain(fixture.token);
    }else{
      expect(fixture.presentation).toBe(isDslTypoSuggestionDiagnosticCode(code)?"explicit-search":"native");
      expect(fixture.source).toContain(fixture.diagnosisToken);
      expect(fixture.source).toContain(fixture.editAnchor);
    }
  }
  for(const code of ["unassigned-geometry-reference","dependency-cycle","module-semantic-invalid","unused-import"]){
    expect(isDslTypoSuggestionDiagnosticCode(code)).toBe(false);
    expect(Object.hasOwn(quickFixCoverageFixtures,code)).toBe(false);
  }
});
it("#2993 missing exercised route receipt cannot pass",()=>{
  const receipts=new Set<string>(quickFixCoverageRequired);
  receipts.delete("unknown-construction");
  receipts.delete("module-unknown-argument");
  expect(missingQuickFixCoverage(receipts).sort()).toEqual(["module-unknown-argument","unknown-construction"]);
});

it("#2993 detects loss of refusal execution for every active route",()=>{for(const receipt of quickFixRequiredReceipts){const completed=new Set(quickFixRequiredReceipts);completed.delete(receipt);expect(missingQuickFixRouteCoverage(completed)).toEqual([receipt]);}});
