import { it } from "vitest";
import { proveSavedEndpointSourceAuthority,proveStaleSavedSourceAuthority,proveFormalReadOnlyGeometryAuthority } from "../../test-support/dslAuthoredGeometrySiteProof";
it("binds exact saved graph source site spans, authored owners and both public endpoint identities",proveSavedEndpointSourceAuthority);
it("rejects mixed compiler graph analysis at all three source entries, even with identical root bytes and revision",proveStaleSavedSourceAuthority);
it("does not promote formal Output graph into authoring authority but supports read-only geometry navigation",proveFormalReadOnlyGeometryAuthority);
