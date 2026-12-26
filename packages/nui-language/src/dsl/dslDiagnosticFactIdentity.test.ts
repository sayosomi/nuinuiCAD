import { describe, expect, it } from "vitest";
import { documentIdFromHost, savedSourceFingerprintFromHost } from "../document/multiDocumentPrimitives";
import { sameAuthoredDiagnosticFact } from "./dslDiagnosticFactIdentity";
import type { DslDiagnostic } from "./dslTypes";

const fact: DslDiagnostic = {
  severity: "error", code: "scalar-type-mismatch", message: "type mismatch", line: 3, column: 2,
  presentation: { key: "diagnostic.scalar-type-mismatch", parameters: { expected: "number", actual: "boolean" } },
  physicalSpan: { sourceRevision: 4, segments: [{ from: 15,to: 19 }] },
  expectedType: { kind: "number" }, actualType: { kind: "boolean" }, exactSpanOnly: true,
  relatedInformation: [{ message: "parameter", physicalSpan: { sourceRevision: 4, segments: [{ from: 6,to: 12 }] } }]
};

describe("#3063 exact diagnostic generation receipt equality",()=>{
  it("recognizes the same compiler fact independently of object identity and parameter insertion order",()=>{
    expect(sameAuthoredDiagnosticFact(fact,{...structuredClone(fact),presentation:{key:"diagnostic.scalar-type-mismatch",parameters:{actual:"boolean",expected:"number"}}})).toBe(true);
  });
  it.each([
    ["physical location", {physicalSpan:{sourceRevision:4,segments:[{from:22,to:26}]}}],
    ["source revision", {physicalSpan:{sourceRevision:5,segments:[{from:15,to:19}]}}],
    ["required type", {expectedType:{kind:"string"}}],
    ["actual type", {actualType:{kind:"string"}}],
    ["severity", {severity:"warning"}],
    ["related location", {relatedInformation:[{message:"parameter",physicalSpan:{sourceRevision:4,segments:[{from:8,to:12}]}}]}],
    ["cause parameters", {presentation:{key:"diagnostic.scalar-type-mismatch",parameters:{expected:"number",actual:"string"}}}],
    ["missing primary position", {physicalSpan:undefined}],
    ["binding owner", {bindingId:"binding:other"}]
  ] as const)("does not merge otherwise identical messages with different %s",(_case,change)=>{
    expect(sameAuthoredDiagnosticFact(fact,{...fact,...change})).toBe(false);
  });
  it("never conflates a saved dependency with the same text and range in another source",()=>{
    const saved = (uri:string,version:string):DslDiagnostic=>({...fact,physicalSpan:undefined,location:{
      source:{kind:"dependency-saved",documentId:documentIdFromHost(uri),savedSourceFingerprint:savedSourceFingerprintFromHost(version)},range:{from:15,to:19}
    }});
    const left=saved("file:///one.nui","same");
    expect(sameAuthoredDiagnosticFact(left,saved("file:///one.nui","same"))).toBe(true);
    expect(sameAuthoredDiagnosticFact(left,saved("file:///two.nui","same"))).toBe(false);
    expect(sameAuthoredDiagnosticFact(left,saved("file:///one.nui","other"))).toBe(false);
    expect(sameAuthoredDiagnosticFact(left,fact)).toBe(false);
  });
});
