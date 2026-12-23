import { describe, expect, it } from "vitest";
import { queryDslCompletion } from "./dslCompletionQuery";
import { compileDslDocument } from "./dslDocument";
import { planDslLayerVisibilityEdit, planDslLayerVisibilityOperation } from "./dslLayerVisibilityEditQuery";
import { parseDslSnapshot } from "./dslParser";
import { queryDslSignatureHelp } from "./dslSignatureHelpQuery";
import { queryDslSourceValueStep, queryDslSourceValueStepIntent } from "./dslSourceValueStepQuery";

const at = (body: string, namespaceTransition?: true) => {
  const marked = "nui 1\n" + body;
  const position = marked.indexOf("|");
  const sourceText = marked.replace("|", "");
  const sourceRevision = 9;
  const source = { normalizedSource: sourceText, sourceRevision };
  const preparsed = parseDslSnapshot(source, true, namespaceTransition);
  const compiled = compileDslDocument(sourceText, {
    namespaceTransition, preparsed, sourceRevision,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, "s" + i]))
  });
  return { source, position, semantic: { compiled, sourceText, sourceRevision } };
};

const labels = (input: ReturnType<typeof at>) => queryDslCompletion(input)?.candidates.map(c => c.label);
const names = (input: ReturnType<typeof at>) => queryDslSignatureHelp(input)?.signatures[0]?.parameters.map(p => p.name);

describe("internal activity authoring", () => {
  it.each([
    ["point P = coordinate(|)", "x"],
    ["move L(from:(0,0), |)", "to"],
    ["transformCopy C(startPoint:(0,0), |)", "parts"]
  ])("projects both candidate and signature keys for %s", (body, kept) => {
    for (const read of [labels, names]) {
      const original = read(at(body));
      expect(original).toContain("enabled");
      expect(original).toContain(kept);
      expect(read(at(body, true))).toEqual(original?.filter(k => k !== "enabled" && k !== "visible"));
    }
  });

  it("keeps other Style properties and suppresses retired value offers", () => {
    const style = "style S {\n  |\n}";
    expect(labels(at(style))).toContain("visible");
    expect(labels(at(style, true))).toContain("width");
    expect(labels(at(style, true))).not.toContain("visible");
    for (const body of ["style S {\n visible: |\n}", "layer ink(visible: |)"]) {
      expect(labels(at(body))).toContain("false");
      expect(labels(at(body, true)) ?? []).toEqual([]);
    }
  });

  it("keeps ordinary same-name Module and record arguments", () => {
    for (const body of [
      "module M(enabled: boolean, visible: boolean) {\n}\ninstance I = M(|)",
      "record Flags(enabled: boolean, visible: boolean)\nconst f: Flags = Flags(|)"
    ]) {
      expect(labels(at(body, true))).toEqual(expect.arrayContaining(["enabled", "visible"]));
    }
  });

  it("uses the live transition mode during recovery and does not reuse stale transition snapshots", () => {
    const live = at("point P = coordinate(x:0, |", true);
    const last = at("point P = coordinate(x:0,y:0)|");
    const result = queryDslCompletion({
      source: live.source, position: live.position,
      recovery: { liveCompiled: live.semantic.compiled, lastGoodCompiled: last.semantic.compiled, mappedStatementIds: new Map() }
    });
    expect(result?.candidates.map(c => c.label)).toEqual(["y"]);
    const stale = { ...live, source: { ...live.source, sourceRevision: 10 } };
    expect(queryDslCompletion(stale)).toBeNull();
    expect(queryDslSignatureHelp(stale)).toBeNull();
  });

  it("distinguishes a construction gate value from an ordinary Module argument", () => {
    const gate = "point P = coordinate(x:1,y:2,visible: |)";
    expect(labels(at(gate)) ?? []).toEqual([]);
    expect(labels(at(gate, true)) ?? []).toEqual([]);
    const ordinary = "module M(visible: boolean) {\n}\ninstance I = M(visible: |)";
    expect(labels(at(ordinary, true))).toContain("false");
    expect(names(at(ordinary.replace("|", "f|alse"), true))).toEqual(["visible"]);
  });

  it("continues to step ordinary same-name values", () => {
    const input = at("const enabled: boolean = f|alse", true);
    const query = { ...input, selections: [{ start: input.position, end: input.position }], direction: 1 as const };
    expect(queryDslSourceValueStep(query)?.edit.newText).toBe("true");
    expect(queryDslSourceValueStepIntent(query).kind).toBe("edit");
  });

  it("rejects Layer text generation through both planners", () => {
    const target = { kind: "default" } as const;
    for (const mode of [undefined, true] as const) {
      const input = at("layer ink|", mode).semantic;
      expect(input.compiled.document).not.toBeNull();
      const single = planDslLayerVisibilityEdit({ ...input, target, visible: false });
      const batch = planDslLayerVisibilityOperation({ ...input, operation: { targets: [target], visible: false } });
      if (mode) {
        expect(single).toBeNull();
        expect(batch).toBeNull();
      } else {
        expect(single?.newText).toContain("visible: false");
        expect(batch?.sourceText).toContain("visible: false");
      }
    }
  });

  it.each([
    "module M() {\n}\ninstance I(enabled:f|alse) = M()",
    "move L(from:(0,0),to:(1,1),enabled:f|alse)",
    "extract E(source:L,parts:[Mark:start..end],visible:f|alse)",
    "style S {\n visible: f|alse\n}", "layer ink(visible:f|alse)", "point P = coordinate(x:1,y:2,enabled:f|alse)"])(
    "owns a retired value without native fallback in %s", body => {
      const input = at(body, true);
      const query = { ...input, selections: [{ start: input.position, end: input.position }], direction: 1 as const };
      expect(queryDslSourceValueStep(query)).toBeNull();
      expect(queryDslSourceValueStepIntent(query)).toEqual({ kind: "noop" });
    });
});
