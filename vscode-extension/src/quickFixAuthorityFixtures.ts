import {
  CONSTRUCTION_CATEGORY_MISMATCH_CODE, MISSING_DECLARED_TYPE_CODE,
  dslTypoSuggestionDiagnosticCodes, type DslTypoSuggestionDiagnosticCode, type NuiQuickFixPlan, type NuiNativeQuickFixDiagnosticCode, nuiNativeQuickFixDiagnosticCodes
} from "@nuinuicad/nui-language";

export type QuickFixCoverageCode=NuiNativeQuickFixDiagnosticCode|DslTypoSuggestionDiagnosticCode;
export const quickFixCoverageRequired=[...dslTypoSuggestionDiagnosticCodes,...nuiNativeQuickFixDiagnosticCodes] as const;

type ActiveFixture={
  kind:"active";
  plan:NuiQuickFixPlan["kind"];
  presentation:"native"|"explicit-search";
  preferred:true|undefined|false;
  source:string;
  diagnosisToken:string;
  editAnchor:string;
  insertAfterAnchor?:true;
  expectedText:string;
  newText:string;
};
type ExcludedFixture={
  kind:"excluded";
  source:string;
  nearestActualCode:string;
  token:string;
  reason:string;
};
type Fixture=ActiveFixture|ExcludedFixture;
const typo=(source:string,token:string,newText:string):ActiveFixture=>({
  kind:"active",plan:"typo-suggestion",presentation:"explicit-search",preferred:false,
  source,diagnosisToken:token,editAnchor:token,expectedText:token,newText
});
const points="nui 1\npoint A=coordinate(x:0,y:0)\npoint B=coordinate(x:10,y:0)\n";
const line="nui 1\nline Anchor = segment(start: (0, 0), end: (10, 0))\n";

/** Hand-authored expected tokens and edit plans. The registered composition
 * test executes every entry, including the non-applicable authored stage. */
export const quickFixCoverageFixtures: Record<QuickFixCoverageCode,Fixture>={
  "unknown-dsl-keyword":typo("nui 1\npont P=coordinate(x:0,y:0)","pont","point"),
  "unknown-type":typo("nui 1\nconst value:numbr=10","numbr","number"),
  "unknown-construction":typo(points+"line L=segmnt(start:A,end:B)","segmnt","segment"),
  "unknown-construction-argument":typo(points+"line L=segment(strat:A,end:B)","strat","start"),
  "undefined-geometry-reference":typo("nui 1\npoint Anchor=coordinate(x:0,y:0)\nline L=segment(start:Anchro,end:Anchor)","Anchro","Anchor"),
  "unresolved-transformation-target":typo(line+"reverse Anchro()","Anchro","Anchor"),
  "unresolved-transformation-stage":{
    kind:"excluded",source:line+"reverse Anchor.moved()",nearestActualCode:"unresolved-transformation-target",token:"moved",
    reason:"Legacy stage spelling is not an authored nui1 transformation target; no current published stage diagnostic authorizes a Quick Fix."
  },
  "undefined-binding":typo("nui 1\nconst width:number=10\nconst result:number=widht","widht","width"),
  "unknown-function":typo("nui 1\nconst value:number=roumd(12.3)","roumd","round"),
  "unknown-function-argument":typo("nui 1\nconst value:number=spreadAngle(lenght:10,spread:20)","lenght","length"),
  "module-unresolved-callee":typo("nui 1\nmodule Pocket(width:number) {\n}\ninstance Use=Pockte(width:10)","Pockte","Pocket"),
  "module-unknown-argument":typo("nui 1\nmodule M(startPoint:point) {\n}\npoint A=coordinate(x:0,y:0)\ninstance Use=M(stratPoint:A)","stratPoint","startPoint"),
  "invalid-choice-literal":{
    kind:"active",plan:"typed-variable",presentation:"native",preferred:true,
    source:"nui 1\nconst side:choice(left)=@center",diagnosisToken:"@center",editAnchor:"center",expectedText:"center",newText:"left"
  },
  [MISSING_DECLARED_TYPE_CODE]:{
    kind:"active",plan:"typed-variable",presentation:"native",preferred:undefined,
    source:"nui 1\nconst width = 10",diagnosisToken:"const",editAnchor:"width",insertAfterAnchor:true,expectedText:"",newText:": "
  },
  [CONSTRUCTION_CATEGORY_MISMATCH_CODE]:{
    kind:"active",plan:"construction-category",presentation:"native",preferred:undefined,
    source:"nui 1\npoint P=segment(start:(0,0),end:(1,0))",diagnosisToken:"segment",editAnchor:"point",expectedText:"point",newText:"line"
  }
};

export const missingQuickFixCoverage=(completed:ReadonlySet<string>)=>
  quickFixCoverageRequired.filter(code=>!completed.has(code));

export const quickFixRequiredReceipts=quickFixCoverageRequired.flatMap(code=>quickFixCoverageFixtures[code].kind==="active"?[`${code}:success`,`${code}:refusal`]:[`${code}:excluded`]);
export const missingQuickFixRouteCoverage=(completed:ReadonlySet<string>)=>quickFixRequiredReceipts.filter(receipt=>!completed.has(receipt));
