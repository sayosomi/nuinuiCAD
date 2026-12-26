import { describe, expect, it, vi } from "vitest";
vi.mock("vscode",()=>({
  DiagnosticSeverity:{Error:0,Warning:1},
  Diagnostic:class Diagnostic {
    constructor(public range:unknown,public message:string,public severity:number){}
  },
  DiagnosticRelatedInformation:class DiagnosticRelatedInformation{
    constructor(public location:unknown,public message:string){}
  }
// @ts-expect-error Vitest runtime supports virtual module options.
}),{virtual:true});
import type * as vscode from "vscode";
import { presentVscodeDiagnostic } from "./vscodeDiagnosticPresentation";

describe("#2994 common Problems presentation",()=>{
  it.each([
    ["en","Undefined binding 'widht'. Did you mean 'width'?","First export with this name"],
    ["ja","未定義の変数「widht」を参照しています。 「width」のことですか？","この名前の最初のexport"]
  ] as const)("keeps exact range, source, code and related owner while localizing %s",(language,message,relatedMessage)=>{
    const range={start:{line:3,character:4},end:{line:3,character:9}} as vscode.Range;
    const location={uri:{toString:()=>"file:///saved.nui"},range:{start:{line:2,character:1},end:{line:2,character:5}}} as vscode.Location;
    const result=presentVscodeDiagnostic({
      severity:"error",message:"fallback base",code:"undefined-binding",
      presentation:{key:"diagnostic.undefined-binding",parameters:{referencedName:"widht"}},
      suffixPresentation:{key:"typoSuggestion.diagnosticSuffix",parameters:{candidate:"width"}}
    },range,"nuinuiCAD",[
      {location,message:"fallback cause",presentation:{key:"diagnostic.related.first-export"}}
    ],language);
    expect(result).toMatchObject({severity:0,source:"nuinuiCAD",code:"undefined-binding",message});
    expect(result.range).toBe(range);
    expect(result.relatedInformation).toHaveLength(1);
    expect(result.relatedInformation?.[0]?.location).toBe(location);
    expect(result.relatedInformation?.[0]?.message).toBe(relatedMessage);
  });

  it("does not invent code, translation or causes; warnings remain warnings",()=>{
    const range={start:{line:0,character:0},end:{line:0,character:1}} as vscode.Range;
    const result=presentVscodeDiagnostic({severity:"warning",message:"original"},range,"nuinuiCAD",[],"en");
    expect(result).toMatchObject({severity:1,source:"nuinuiCAD",message:"original"});
    expect(result.code).toBeUndefined();
    expect(result.relatedInformation).toBeUndefined();
    expect(result.range).toBe(range);
  });
});
