import { describe, expect, it } from "vitest";
import { buildMultiDocumentImportGraph, SavedDocumentArtifactCache } from "../document/multiDocumentImportGraph";
import { moduleDeclarationContributor } from "../document/multiDocumentModuleSemantics";
import { documentIdFromHost, savedSourceFingerprintFromHost } from "../document/multiDocumentPrimitives";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";

const parse = (normalizedSource: string, transition?: true) =>
  parseDslSnapshot({ normalizedSource, sourceRevision: 17 }, true, transition);
const line = "line L = segment(start:(1,2),end:(4,2))";

describe("internal activity gate transition", () => {
  it.each([
    ["element", "point P = coordinate(x:0,y:1,\n  enabled:false)"],
    ["group", "group G(visible:true) {\n" + line + "\n}"],
    ["moduleInstance", "module M(enabled: boolean) {\n" + line + "\n}\ninstance I(enabled:false) = M(enabled:true)"],
    ["extract", line + "\nextract E(source:L, parts:[Mark:start..end], visible:false)"],
    ["transformCopy", line + "\ntransformCopy E(startPoint:(0,0), parts:[Mark:L], enabled:false)"],
    ["style", "style S {\n  visible:false\n}"],
    ["layerDeclaration", "layer ink(visible:false)"],
    ["layerConfiguration", "layer ink\nlayer all ink(visible:false)"],
    ["layerConfiguration", "layer default(visible:false)"],
    ["transformation", line + "\nmove L(from:(0,0),to:(10,0),enabled:false)"]
  ])("rejects only the authored %s key at its physical position", (owner, body) => {
    const source = "nui 1\n" + body;
    expect(parse(source).diagnostics).toEqual([]);
    const key = body.includes("visible:") ? "visible" : "enabled";
    const from = source.indexOf(key + (owner === "moduleInstance" ? ":false" : ":"));
    expect(parse(source, true).diagnostics.filter(d=>d.code!=="namespace-group-block-retired")).toMatchObject([{
      severity: "error", code: "retired-activity-" + owner + "-" + key, sourceRevision: 17,
      line: source.slice(0, from).split("\n").length, column: from - source.lastIndexOf("\n", from),
      physicalSpan: { sourceRevision: 17, segments: [{ from, to: from + key.length }] }
    }]);
  });

  it.each(["authoring", "formal-output"] as const)("blocks %s compilation before evaluation", sourcePurpose => {
    const source = "nui 1\nconst flag: boolean = false\npoint P = coordinate(x:1,y:2,enabled:flag,visible:true)";
    const options = { sourcePurpose, assignedStatementIds: new Map([[1, "flag-id"]]) };
    const current = compileDslDocument(source, options);
    expect(current.diagnostics).toEqual([]);
    expect(current.document).not.toBeNull();
    const result = compileDslDocument(source, { ...options, namespaceTransition: true });
    expect(result.diagnostics.map(d => d.code)).toEqual(["retired-activity-element-enabled", "retired-activity-element-visible"]);
    expect(result.document).toBeNull();
  });

  it.each(["authoring", "formal-output"] as const)("rejects a saved Module gate in %s", async rootPurpose => {
    const library = documentIdFromHost("library");
    const cache = new SavedDocumentArtifactCache();
    const fingerprint = savedSourceFingerprintFromHost("v1");
    const build = (namespaceTransition?: true) => buildMultiDocumentImportGraph({
      cache, namespaceTransition, rootPurpose, declarationContributors: [moduleDeclarationContributor],
      root: {
        kind: "root-current", documentId: documentIdFromHost("root"), sourceRevision: 3,
        normalizedSource: 'nui 1\nimport "./lib.nui" as lib\ninstance I = lib::M()'
      },
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: library, savedSourceFingerprint: fingerprint,
          normalizedSource: "nui 1\nexport module M() {\npoint P = coordinate(x:1,y:2,visible:false)\n}"
        } };
      } }
    });
    expect((await build()).valid).toBe(true);
    const result = await build(true);
    expect(result.valid).toBe(false);
    expect(result.edges).toMatchObject([{ failureReason: "invalid-source" }]);
    expect(cache.get(library, fingerprint, true, true)?.parsed.diagnostics).toMatchObject([
      { code: "retired-activity-element-visible", line: 3 }
    ]);
  });

  it("preserves ordinary values, members, arguments, strings and control flow", () => {
    const source = [
      "nui 1", "record Flags(visible: boolean)", "const enabled: boolean = true",
      "const flags: Flags = Flags(visible: enabled)", "const visible: boolean = flags.visible",
      'const note: string = "enabled:false, visible:true"',
      "module M(enabled: boolean, visible: boolean) {", "if (enabled) {",
      "for i in range(min:0,max:2,step:1) {", "point P = coordinate(x:i,y:0)", "}", "}", "}",
      "instance I = M(enabled:enabled,visible:visible)"
    ].join("\n");
    expect(parse(source, true).diagnostics).toEqual([]);
  });
});
