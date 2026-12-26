import { describe, expect, it } from "vitest";
import type { DslDiagnostic, DslDiagnosticRelatedInformation, NuiDiagnostic, NuiDiagnosticRelatedInformation, NuiDiagnosticRange, NuiDiagnosticPosition } from "@nuinuicad/nui-language";
import type { DocumentQualifiedSourceLocation, DocumentSourceIdentity } from "@nuinuicad/nui-language/workspace";
import type { VscodeMultiDocumentDiagnostic, VscodeMultiDocumentDiagnosticRelatedInformation } from "./multiDocumentHost";

/**
 * #2994: classify the authored and projected diagnostic types, not an
 * enumeration of diagnostic codes. The mapped types require optional keys
 * too, so a newly added field must receive an owner and a witness.
 */
type FieldDisposition = "display" | "position-proof" | "author-only" | "host-derived";
type FieldCoverage = { disposition: FieldDisposition; witness: string };
type FieldLedger<T> = { [Key in keyof T]-?: FieldCoverage };
const display = (witness:string):FieldCoverage=>({disposition:"display",witness});
const position = (witness:string):FieldCoverage=>({disposition:"position-proof",witness});
const authored = (witness:string):FieldCoverage=>({disposition:"author-only",witness});
const derived = (witness:string):FieldCoverage=>({disposition:"host-derived",witness});

const authoredFields = {
  severity:display("Error and Warning"),
  isolatedExtractPart:authored("compiler isolation / output validity; not display authority"),
  line:position("legacy line/column fallback"),
  column:position("legacy line/column fallback; one-based to UTF-16"),
  message:display("localized or original message"),
  presentation:display("translation key and parameters"),
  sourceRevision:position("source owner version checked by caller"),
  physicalSpan:position("normalized physical offsets and exact range"),
  location:position("document-qualified graph location; never a root fallback"),
  relatedInformation:display("cause message and location independently projected"),
  code:display("optional stable machine code"),
  expectedType:authored("compiler type diagnostic and Quick Fix context"),
  actualType:authored("compiler type diagnostic and Quick Fix context"),
  bindingId:authored("compiler identity, not VS Code diagnostic metadata"),
  elementId:authored("evaluation attribution, not display identity"),
  propertyKey:authored("evaluation attribution, not display identity"),
  origin:authored("runtime versus compile-time publication owner"),
  exactSpanOnly:position("missing or invalid exact range is rejected"),
  navigationTarget:authored("Source navigation/Quick Fix; no alternative range guessing"),
  logicalSpan:authored("compiler logical-to-physical projection"),
  statementIndex:authored("compiler statement ownership")
} satisfies FieldLedger<DslDiagnostic>;

const authoredRelated = {
  message:display("related fallback text"),
  physicalSpan:position("each related location has its own exact span"),
  presentation:display("related translation")
} satisfies FieldLedger<DslDiagnosticRelatedInformation>;

const commonFields = {
  severity:display("Error and Warning"),
  message:display("localization fallback"),
  presentation:display("localized primary message"),
  suffixPresentation:display("independent localized suffix"),
  relatedInformation:display("valid related causes only"),
  code:display("optional code preserved for Quick Fix")
};
const localFields = {
  ...commonFields,
  range:position("normalized current document range"),
  source:display("local projection source")
} satisfies FieldLedger<NuiDiagnostic>;
const graphFields = {
  ...commonFields,
  location:position("verified document/revision/fingerprint and range")
} satisfies FieldLedger<VscodeMultiDocumentDiagnostic>;
const localRelated = {
  message:display("localized related message"),
  range:position("current document related range"),
  presentation:display("related localization")
} satisfies FieldLedger<NuiDiagnosticRelatedInformation>;
const graphRelated = {
  message:display("localized related message"),
  location:position("independent graph document and version proof"),
  presentation:display("related localization")
} satisfies FieldLedger<VscodeMultiDocumentDiagnosticRelatedInformation>;
const localPosition = {
  line:position("zero-based line"),
  character:position("zero-based UTF-16 position")
} satisfies FieldLedger<NuiDiagnosticPosition>;
const localRange = {
  start:position("strict range start"),
  end:position("strict range end")
} satisfies FieldLedger<NuiDiagnosticRange>;
const qualifiedRange = {
  source:position("canonical physical document identity"),
  range:position("normalized UTF-16 offsets")
} satisfies FieldLedger<DocumentQualifiedSourceLocation>;
const rootIdentity = {
  kind:position("root-current origin, no saved-path fallback"),
  documentId:position("actual installed document"),
  sourceRevision:position("current editor revision")
} satisfies FieldLedger<Extract<DocumentSourceIdentity,{kind:"root-current"}>>;
const savedIdentity = {
  kind:position("dependency-saved origin"),
  documentId:position("canonical saved dependency"),
  savedSourceFingerprint:position("saved fingerprint; dirty open editor ineligible")
} satisfies FieldLedger<Extract<DocumentSourceIdentity,{kind:"dependency-saved"}>>;

const severity = {
  error:display("VS Code Error severity"),
  warning:display("VS Code Warning severity")
} satisfies Record<DslDiagnostic["severity"],FieldCoverage>;
const hostProjection = {
  localSource:display("NuiDiagnostic.source"),
  qualifiedSource:derived("nuinuiCAD source label, never inferred from text"),
  invalidPrimary:position("do not publish"),
  invalidRelated:position("drop only invalid cause"),
  locale:derived("same ranges and code in ja and en"),
  stalePublication:position("captured graph owner, document version, analysis state verified")
};

/** Runtime witness validation is separate from compile-time exhaustiveness. */
const missingFields=(required:readonly string[],candidate:Record<string,FieldCoverage|undefined>)=>
  required.filter(key=>!candidate[key]?.witness.trim()||!["display","position-proof","author-only","host-derived"].includes(candidate[key]!.disposition));

describe("#2994 diagnostic presentation coverage contract",()=>{
  it("classifies every authored, local, graph, range and related-information field",()=>{
    for(const ledger of [authoredFields,authoredRelated,localFields,graphFields,localRelated,graphRelated,localPosition,localRange,qualifiedRange,rootIdentity,savedIdentity,severity,hostProjection]){
      expect(missingFields(Object.keys(ledger),ledger)).toEqual([]);
    }
    expect(Object.keys(commonFields).sort()).toEqual(["code","message","presentation","relatedInformation","severity","suffixPresentation"]);
    expect(localRelated.range.disposition).toBe("position-proof");
    expect(graphRelated.location.disposition).toBe("position-proof");
    expect(graphFields.location.witness).toContain("fingerprint");
  });

  it("detects missing related-info, invalid location proof and undocumented display fields",()=>{
    const omitted:Record<string,FieldCoverage|undefined>={...graphFields};
    delete omitted.relatedInformation;
    omitted.location={disposition:"position-proof",witness:""};
    expect(missingFields(Object.keys(graphFields),omitted)).toEqual(["relatedInformation","location"].sort((a,b)=>Object.keys(graphFields).indexOf(a)-Object.keys(graphFields).indexOf(b)));
    const unclassified:Record<string,FieldCoverage|undefined>={...localFields,code:undefined};
    expect(missingFields(Object.keys(localFields),unclassified)).toEqual(["code"]);
  });
});
