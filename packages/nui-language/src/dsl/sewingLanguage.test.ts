import { describe, expect, it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { queryDslDefinition } from "./dslDefinitionQuery";
import { queryDslReferences } from "./dslReferencesQuery";
import { planDslRenameEditsResult } from "./dslRenameQuery";
import { queryDslCompletion } from "./dslCompletionQuery";

const sample = `nui 1
const Pressure: number = 120
fabric Cotton(weftDeg:0, weftStiffness:40, warpStiffness:60, shearStiffness:25, bend:0.00003, densityKgM2:0.3, roughness:0.8)
module Pattern() {
  line Edge = segment(start:(0,0),end:(8,0))
  panel Inner(outline:[rim: Edge],marks:[dot:Edge#start])
  export { cut: Inner, lineA: Edge }
}
instance item = Pattern()
line Dup = from(source:item.lineA)
panel P(outline:[rim: Dup], marks:[dot:item.lineA#end])
assembly Sample(fabric:Cotton, front:A) {
  piece A(panel:item.cut)
  piece B(panel:P)
  sew Join(a:[A.rim], b:[reverse(B.rim)], match:[(A.dot,B.dot)])
  chamber Body(parts:[A,B], pressurePa:Pressure)
}`;

function snapshot(text = sample) {
  const source = { normalizedSource: text, sourceRevision: 1 };
  const compiled = compileDslDocument(text, { sourceRevision: 1, stagedRootScalarReferenceRoles: true });
  return { source, semantic: { compiled, sourceRevision: 1 } };
}

function rename(text: string, position: number, name: string) {
  const input = snapshot(text);
  expect(input.semantic.compiled.diagnostics).toEqual([]);
  const result = planDslRenameEditsResult(input, position, name);
  if (result.status !== "ok") throw new Error(JSON.stringify(result.rejection));
  const updated = [...result.plan.edits]
    .sort((a, b) => b.from - a.from)
    .reduce((source, edit) => {
      expect(source.slice(edit.from, edit.to)).toBe(edit.expectedText);
      return source.slice(0, edit.from) + edit.newText + source.slice(edit.to);
    }, text);
  expect(snapshot(updated).semantic.compiled.diagnostics).toEqual([]);
  return updated;
}

describe("sewing language queries", () => {
  it("resolves the internal panel member as an insert target for completion and rename", () => {
    const text = sample.replace("dot:item.lineA#end]", "dot:item.lineA#end], internal:[slot:Dup]")
      .replace("assembly Sample", "panel Wing(outline:[foot:Dup,tip:Dup])\nassembly Sample")
      .replace("  chamber Body", `  piece Tab(panel:Wing)
  free [Tab.tip]
  insert Pin(root:Tab.foot,into:B.slot,rangeMm:[1,3])
  chamber Body`);
    const position = text.indexOf("B.slot") + 2;
    expect(rename(text, position, "cutLine")).toBe(text.replaceAll("slot", "cutLine"));
    const labels = (at: number) => queryDslCompletion({ ...snapshot(text), position: at })?.candidates.map(c => c.label);
    expect(labels(position)).toEqual(["slot"]);
    expect(labels(position - 2)?.sort()).toEqual(["B", "Join"]);
  });

  const folded = sample.replace("assembly Sample", `panel Arm(outline:[u: Dup, v: Dup, edge: Dup])
assembly Sample`).replace("  chamber Body", `  piece Top(panel:Arm)
  piece Bottom(panel:Arm)
  insert Shoulder(root:reverse([Upper, Lower]),into:Join,rangeMm:[0,8])
  sew Upper(a:[Top.u],b:[reverse(Top.v)])
  sew Lower(a:[reverse(Bottom.u)],b:[Bottom.v])
  sew Outer(a:[Top.edge],b:[Bottom.edge])
  chamber Bag(parts:[Top,Bottom],pressurePa:90)
  chamber Body`);
  it("targets only the inner sew in forward and preserves comments across rename", () => {
    const text = sample.replace("  chamber Body", [
      "  piece Top(panel:P)",
      "  piece Under(panel:P)",
      "  sew forward(a:[Top.rim],b:[Under.rim])",
      "  insert Mount(root: forward /* direction */ ( /* cut */ forward /* end */ ), into: Join, rangeMm:[1,3])",
      "  chamber Bag(parts:[Top,Under],pressurePa:90)",
      "  chamber Body",
    ].join("\n"));
    const position = text.lastIndexOf("forward");
    const input = snapshot(text);
    const q = { ...input, position };
    const declaration = text.indexOf("forward");
    const use = { from: position, to: position + 7 };
    expect(queryDslDefinition(q)?.declarationRange).toEqual({ from: declaration, to: declaration + 7 });
    expect(queryDslReferences(q)?.referenceRanges).toEqual([use]);
    expect(queryDslCompletion(q)?.replacementRange).toEqual(use);
    const names = queryDslCompletion(q)?.candidates.map(c => c.label);
    expect(names).toContain("forward");
    expect(names).not.toContain("Top");
    expect(rename(text, position, "Foot")).toBe(text.replace("sew forward", "sew Foot").replace("forward /* end", "Foot /* end"));
    const bare = text.replace("forward /* direction */ ( /* cut */ forward /* end */ )", "forward");
    expect(snapshot(bare).semantic.compiled.diagnostics).toEqual([]);
  });

  it("binds both fold seams inside reverse, preserving the list on rename", () => {
    for (const name of ["Upper", "Lower"]) {
      const position = folded.indexOf(name);
      expect(rename(folded, position, "Folded")).toBe(folded.replaceAll(name, "Folded"));
      const labels = queryDslCompletion({ ...snapshot(folded), position })?.candidates.map(c => c.label);
      expect(labels).toContain(name);
      expect(labels).not.toContain("Top");
    }
  });

  it.each([
    ["[Upper]", /Shoulder.*2本/],
    ["[Upper, Upper]", /Shoulder.*別々/],
    ["[Upper, Outer]", /Shoulder.*同じ布/],
    ["[Upper, Missing]", /Shoulder.*Missing/],
    ["[Upper, Bottom.u]", /Shoulder.*Bottom.u/],
  ] as const)("rejects invalid fold references %s", (refs, message) => {
    const input = snapshot(folded.replace("reverse([Upper, Lower])", refs));
    expect(input.semantic.compiled.diagnostics.some(d => message.test(d.message))).toBe(true);
  });

  it.each([
    ["Cotton", "fabric:Cotton", 2],
    ["P", "panel:P", 2],
    ["A", "front:A", 5],
    ["B", "reverse(B", 4],
    ["rim", "A.rim", 2],
    ["dot", "B.dot", 2],
    ["item", "panel:item", 4],
    ["cut", "item.cut", 2],
    ["Inner", "cut: Inner", 2],
    ["Edge", "dot:Edge", 4],
    ["Dup", "rim: Dup", 2],
    ["lineA", "dot:item.lineA", 3],
    ["Pressure", "pressurePa:Pressure", 2]
  ] as const)("connects %s through %s", (name, site, count) => {
    const position = sample.indexOf(site) + site.length - name.length;
    const q = { ...snapshot(), position };
    const definition = queryDslDefinition(q);
    const refs = queryDslReferences(q);
    expect(definition?.referenceRange).toEqual({ from: position, to: position + name.length });
    expect(refs?.declarationRange).toEqual(definition?.declarationRange);
    expect(refs?.referenceRanges).toHaveLength(count - 1);
    const changed = rename(sample, position, "新名称");
    expect(changed.split("新名称")).toHaveLength(count + 1);
    expect(rename(sample, definition!.declarationRange.from, "新名称")).toBe(changed);
  });

  it("preserves other panel fields, endpoint selectors, comments and multiline ranges", () => {
    const text = sample.replace("A.rim", "\n    A.rim, // A.rim\n  ");
    const changed = rename(text, text.indexOf("A.rim") + 2, "外周");
    expect(changed).toBe(text.replace("rim: Edge", "外周: Edge").replace("A.rim", "A.外周"));
    expect(rename(sample, sample.indexOf("Edge#start"), "X").includes("X#start")).toBe(true);
  });

  it("rejects collisions and stale source", () => {
    const input = snapshot();
    for (const [site, name] of [
      ["A.rim", "dot"],
      ["A.rim", "x.y"],
      ["front:A", "B"]
    ]) {
      expect(planDslRenameEditsResult(input, sample.indexOf(site) + (site === "front:A" ? 6 : 2), name).status).toBe(
        "rejected"
      );
    }
    const stale = { ...input, source: { ...input.source, sourceRevision: 2 } };
    expect(queryDslReferences({ ...stale, position: sample.indexOf("A.rim") })).toBeNull();
    expect(planDslRenameEditsResult(stale, sample.indexOf("A.rim"), "C").status).toBe("rejected");
  });

  it.each([
    ["dart Fold(left:A.rim,right:A.base,ease:|)", ["@none", "@stretchShorter", "@leftIntoRight", "@rightIntoLeft"]],
    ["sew Side(a:[A.rim],b:[B.rim],ease:|)", ["@none", "@stretchShorter", "@aIntoB", "@bIntoA"]],
    ["sew Side(a:[A.rim],b:[B.rim],ease:@a|)", ["@aIntoB"]],
    ["insert Tab(root:Base,into:Join,rangeMm:[0,5],halfFold:@|)", ["@start", "@end"]],
    ["insert Tab(root:A.rim,into:B.slot,rangeMm:[0,5],slitStart:@|)", ["@boundary"]],
    ["insert Tab(root:A.rim,into:Join,rangeMm:[0,5],ease:@|)", ["@none", "@stretchShorter"]]
  ] as const)("completes only the allowed values of %s", (statement, expected) => {
    const marked = sample.replace("  chamber", "  " + statement + "\n  chamber");
    const result = queryDslCompletion({ ...snapshot(marked.replace("|", "")), position: marked.indexOf("|") });
    expect(result?.candidates.map(c => c.label).sort()).toEqual([...expected].sort());
  });

  it.each([
    ["Edge#start", "Edge#", "end", "x"],
    ["item.lineA#end", "item.lineA#", "start", "x"],
    ["A.rim", "A.", "rim", "dot"],
    ["B.dot", "B.", "dot", "rim"],
    ["panel:item.cut", "panel:item.", "cut", "lineA"],
    ["front:A", "front:", "B", "Join"],
    ["fabric:Cotton", "fabric:C", "Cotton", "P"],
    ["pressurePa:Pressure", "pressurePa:P", "Pressure", "Pattern"],
    ["reverse(B.rim)", "reverse(B.)", "rim", "dot"]
  ])("completes %s by operand", (before, after, yes, no) => {
    const text = sample.replace(before, after);
    const position = sample.indexOf(before) + after.replace(/\)$/, "").length;
    const result = queryDslCompletion({ ...snapshot(text), position });
    expect(result?.candidates.map((c) => c.label)).toContain(yes);
    expect(result?.candidates.map((c) => c.label)).not.toContain(no);
    expect(result?.replacementRange.to).toBe(position);
  });
});

it("keeps the shorthand backing distinct from the public panel slot", () => {
  const text = sample.replace("cut: Inner", "Inner").replace("item.cut", "item.Inner");
  expect(rename(text, text.indexOf("panel Inner") + 6, "Local")).toBe(
    text.replace("panel Inner", "panel Local").replace("export { Inner", "export { Inner: Local")
  );
  expect(rename(text, text.indexOf("item.Inner") + 5, "Public")).toBe(
    text.replace("export { Inner", "export { Public: Inner").replace("item.Inner", "item.Public")
  );
});

it("tracks texture source, layer, drawing order and numeric color channels", () => {
  const text = sample
    .replace(
      "fabric Cotton",
      [
        "const Tone:number=0.5",
        "layer Ink",
        "namespace Art {",
        "  line Stroke in Ink=segment(start:(0,0),end:(1,1))",
        "}",
        "fabric Cotton"
      ].join("\n")
    )
    .replace(
      "  chamber",
      [
        "  texture Face(target:A, source:Art, layers:[Ink], order:[Art::Stroke])",
        "  color Background(targets:[A,B],linearRGB:(Tone,0,Tone))",
        "  chamber"
      ].join("\n")
    );
  for (const name of ["Art", "Ink", "Stroke", "Tone"]) {
    expect(rename(text, text.lastIndexOf(name), "新しい名前")).toBe(text.replaceAll(name, "新しい名前"));
  }
  const dynamic = text.replace("layers:[Ink]", "layers:[all Ink]");
  expect(planDslRenameEditsResult(snapshot(dynamic), dynamic.indexOf("Ink"), "Shade").status).toBe("rejected");
});

it("resolves the two side selectors to a single authored piece and member", () => {
  const text = sample
    .replace("  piece B(panel:P)", "  bothSides {\n    piece B(panel:P)\n  }")
    .replace("outline:[rim: Dup]", "outline:[rim: Dup, back:Dup]")
    .replace("outline:[rim: Edge]", "outline:[rim: Edge, other:Edge]")
    .replace("reverse(B.rim)", "reverse(B.L.rim)")
    .replace("B.dot", "B.L.dot")
    .replace("  chamber", "  sew Other(a:[A.other],b:[B.R.rim])\n  sew Spine(a:[B.L.back],b:[B.R.back])\n  chamber");
  expect(rename(text, text.indexOf("B.L.rim") + 4, "脇")).toBe(
    text.replace("rim: Dup", "脇: Dup").replace("B.L.rim", "B.L.脇").replace("B.R.rim", "B.R.脇")
  );
  expect(rename(text, text.indexOf("B.L.rim"), "後ろ")).toBe(
    text.replace("piece B(", "piece 後ろ(").replaceAll("B.", "後ろ.").replace("A,B]", "A,後ろ]")
  );
  const complete = (suffix: string) => {
    const pos = text.indexOf("B.L.rim");
    const source = text.replace("B.L.rim", suffix);
    return queryDslCompletion({ ...snapshot(source), position: pos + suffix.length })?.candidates.map((c) => c.label);
  };
  expect(complete("B.")).toEqual(["L", "R"]);
  expect(complete("B.R.")).toEqual(["rim", "back"]);
});

it("offers only applicable statements, keys and choice spellings at the caret", () => {
  const labels = (marked: string) =>
    queryDslCompletion({
      ...snapshot(marked.replace("|", "")),
      position: marked.indexOf("|")
    })?.candidates.map((c) => c.label);
  expect(labels(sample + "\n|")).toContain("assembly");
  expect(labels(sample + "\n|")).not.toContain("sew");
  expect(labels(sample.replace("  sew Join", "  |\n  sew Join"))).toContain("bothSides");
  expect(labels(sample.replace("  sew Join", "  |\n  sew Join"))).not.toContain("panel");
  expect(labels(sample.replace("panel:P", "panel:P, f|"))).toEqual(["fabric", "facing"]);
  expect(labels(sample.replace("pressurePa:Pressure", "pressurePa:Pressure, fill:@a|"))).toEqual(["@afterSewing"]);
  expect(labels(sample.replace("panel:P", "panel:P, fa|cing:@front"))).not.toContain("panel");
  expect(labels(sample.replace("A.rim", "A.|rim"))).toEqual(["rim"]);
  expect(labels(sample.replace("A.rim", "A.rim, // A.|\n   "))).toBeUndefined();
});

it.each([true, false])("renames generated parts used in panel geometry (module %s)", (inside) => {
  const body = [
    "line Edge=segment(start:(0,0),end:(8,0))",
    "extract Parts(source:Edge,parts:[lower:start..end])",
    "panel Cut(outline:[rim:Parts.lower],marks:[center:Parts.lower#start])"
  ].join("\n");
  const text = "nui 1\n" + (inside ? "module Pattern() {\n" + body + "\nexport { Cut }\n}" : body);
  for (const pos of [text.indexOf("lower"), text.lastIndexOf("lower")])
    expect(rename(text, pos, "bottom")).toBe(text.replaceAll("lower", "bottom"));
  for (const [operand, prefix, candidate] of [
    ["Parts.lower", "Parts.", "lower"],
    ["Parts.lower#start", "Parts.lower#", "end"]
  ]) {
    const partial = text.replace(operand, prefix);
    const result = queryDslCompletion({ ...snapshot(partial), position: text.indexOf(operand) + prefix.length });
    expect(result?.candidates.map((c) => c.label)).toContain(candidate);
  }
});

it("offers artwork containers instead of individual lines", () => {
  const text = sample.replace("  chamber", "  texture Face(target:A,source:,layers:[Ink])\n  chamber");
  const position = text.indexOf("source:,") + 7;
  const labels = queryDslCompletion({ ...snapshot(text), position })?.candidates.map((c) => c.label);
  expect(labels).toContain("item");
  expect(labels).not.toContain("Dup");
});

it("limits panel paths, endpoints and artwork order to compatible geometry", () => {
  const text = sample
    .replace(
      "panel P(",
      [
        'text Label=label(text:"test",anchor:(0,0),size:10)',
        "point Tip=coordinate(x:0,y:0)",
        "const Used:line=Dup",
        "const Route:path=Dup",
        "group Art = [Dup]",
        "layer Ink",
        "panel P("
      ].join("\n")
    )
    .replace("  chamber", "  texture Picture(target:A,source:Art,layers:[Ink],order:[Dup])\n  chamber");
  expect(snapshot(text).semantic.compiled.diagnostics).toEqual([]);
  const candidates = (source: string, marked: string) => {
    const input = text.replace(source, marked);
    return queryDslCompletion({ ...snapshot(input.replace("|", "")), position: input.indexOf("|") })?.candidates.map(
      (c) => c.label
    );
  };
  const outline = candidates("rim: Dup", "rim: |");
  expect(outline).toEqual(expect.arrayContaining(["Dup", "Used", "Route"]));
  for (const name of ["Label", "Tip"]) expect(outline).not.toContain(name);
  const marks = candidates("dot:item.lineA#end", "dot:|");
  expect(marks).toContain("Tip");
  expect(marks).not.toContain("Label");
  for (const path of ["Used", "Route", "Dup"])
    expect(candidates("dot:item.lineA#end", "dot:" + path + "#|")).toEqual(["start", "end"]);
  for (const other of ["Tip", "Label"]) expect(candidates("dot:item.lineA#end", "dot:" + other + "#|")).toEqual([]);
  const order = candidates("order:[Dup]", "order:[|]");
  expect(order).toContain("Dup");
  for (const name of ["Tip", "Label", "Used", "Route"]) expect(order).not.toContain(name);
});

it("resolves and renames a diamond through a published panel without exposing its private line", () => {
  const text = sample
    .replace("panel Inner(", "panel Inner(internal:[waist:Edge],")
    .replace("  sew Join", "  dart Fold(diamond:A.waist)\n  sew Join");
  const position = text.lastIndexOf("waist");
  const q = { ...snapshot(text), position };
  const from = text.indexOf("waist");
  expect(queryDslDefinition(q)?.declarationRange).toEqual({ from, to: from + 5 });
  expect(queryDslReferences(q)?.referenceRanges).toEqual([{ from: position, to: position + 5 }]);
  expect(rename(text, position, "腰")).toBe(text.replaceAll("waist", "腰"));
  expect(rename(text, text.indexOf("waist:Edge") + 6, "輪")).toContain("waist:輪");
  function labels(before: string, after: string) {
    const partial = text.replace(before, after);
    return queryDslCompletion({ ...snapshot(partial), position: text.indexOf(before) + after.length })?.candidates.map(c => c.label);
  }
  expect(labels("A.waist", "A.")).toEqual(["waist"]);
  expect(labels("A.rim", "A.")).toEqual(["rim"]);
  expect(labels("A.waist", "A.waist, ")).toEqual(["toleranceMm", "bend"]);
  expect(labels("diamond:A.waist", "left:A.rim, ")).toEqual(["right", "toleranceMm", "bend", "ease"]);
});

it("binds marks in a tuck stack and follows both unfilled pieces on rename", () => {
  const text = sample.replace("assembly Sample", `panel Skin(outline:[base:Dup, rim:Dup],marks:[p:Dup#start,m:Dup#end,q:Dup#end])
assembly Sample`).replace("  chamber Body", `  piece InnerEar(panel:Skin)
  piece OuterEar(panel:Skin)
  unfilled Pair(parts:[InnerEar,OuterEar])
  sew Base(a:[InnerEar.base],b:[OuterEar.base])
  sew Rim(a:[InnerEar.rim],b:[OuterEar.rim])
  tuck Pinch(edge:InnerEar.base,stack:[InnerEar.p,InnerEar.m,InnerEar.q],tip:InnerEar.q,layTo:InnerEar.p,stayMm:Pressure)
  insert Mount(root:Base,into:Join,rangeMm:[0,8])
  chamber Body`);
  expect(rename(text, text.indexOf("InnerEar.m") + 9, "middle")).toContain("InnerEar.middle");
  expect(rename(text, text.indexOf("parts:[InnerEar") + 7, "Lining")).toBe(text.replaceAll("InnerEar", "Lining"));
  const position = text.indexOf("InnerEar.m") + 9;
  const labels = queryDslCompletion({ ...snapshot(text), position })?.candidates.map(c => c.label);
  expect(labels).toEqual(expect.arrayContaining(["p", "m", "q"]));
});
