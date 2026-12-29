import { describe, expect, it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { parseDsl } from "./dslParser";
import { compileFreshCanonicalText } from "../document/canonicalDocument";

const fabric = "fabric 生地(weftDeg:0, weftStiffness:50, warpStiffness:60, shearStiffness:25, bend:0.00003, densityKgM2:0.3, roughness:0.8)";
const bag = `nui 1
${fabric}
point Top = coordinate(x:0, y:20)
point Base = coordinate(x:0, y:0)
point Corner = coordinate(x:-20, y:10)
point Notch = coordinate(x:-10, y:15)
line Upper = segment(start:Top, end:Corner)
line Lower = segment(start:Corner, end:Base)
line Axis = segment(start:Base, end:Top)
panel FrontPanel(
  symmetry: [Top, Base],
  outline: [A: Upper, B: Lower],
  marks: [middle: Notch],
)
panel BackPanel(outline:[A: Upper, B: Lower, I: Axis])
module Tab() {
  line Root = segment(start:(0,0),end:(8,0))
  arc Rim = arc(center:(4,0),radius:4,start:0,end:180)
  panel Cut(outline:[root: Root, rim: Rim])
  export { shape: Cut }
}
instance tab = Tab()
assembly 袋(fabric:生地, front:Front) {
  chamber Main(parts:[Front,Back], pressurePa:120)
  sew Spine(a:[Back.L.I], b:[Back.R.I])
  bothSides {
    insert Mount(root:BaseSeam, into:Edge, center:Front.middle)
    chamber Tip(parts:[One,Two], pressurePa:65)
    sew BaseSeam(a:[One.root], b:[Two.root], bend:0.001)
    sew Boundary(a:[One.rim], b:[Two.rim])
    sew Edge(a:[Front.A, Front.B], b:[Back.A, Back.B])
    piece Back(panel:BackPanel)
    piece One(panel:tab.shape)
    piece Two(panel:tab.shape)
  }
  piece Front(panel:FrontPanel)
}`;

describe("#3325 sewing source", () => {
  it("binds forward references, expands two bags and keeps the symmetric front whole", () => {
    const compiled = compileDslDocument(bag);
    expect(compiled.diagnostics).toEqual([]);
    const [plan] = compiled.sewingAssemblies!;
    expect(plan.front.name).toBe("Front");
    expect(plan.pieces.map(p => p.name).sort()).toEqual(["Back.L", "Back.R", "Front", "One.L", "One.R", "Two.L", "Two.R"]);
    expect(plan.seams.filter(s => s.name === "Spine")).toHaveLength(1);
    expect(plan.seams.filter(s => s.name.startsWith("Edge")).map(s => s.a.map(m => m.side))).toEqual([["L","L"], ["R","R"]]);
    expect(plan.inserts.map(i => [i.name, i.center?.piece.name, i.center?.side, i.into.name])).toEqual([
      ["Mount.L","Front","L","Edge.L"], ["Mount.R","Front","R","Edge.R"],
    ]);
    expect(plan.chambers.map(c => [c.name, c.fill, c.pressurePa, c.parts.map(p => p.name)])).toEqual([
      ["Main","afterSewing","120",["Front","Back.L","Back.R"]],
      ["Tip.L","beforeInsert","65",["One.L","Two.L"]], ["Tip.R","beforeInsert","65",["One.R","Two.R"]],
    ]);
    expect(plan.seams.map(s => [s.name, s.bend])).toEqual([
      ["Spine",undefined], ["BaseSeam.L","0.001"], ["BaseSeam.R","0.001"],
      ["Boundary.L","0"], ["Boundary.R","0"], ["Edge.L",undefined], ["Edge.R",undefined],
    ]);
  });

  it("preserves distinct instance identities and independently assigned pressures", () => {
    const source = bag.replace("instance tab", "instance other = Tab()\ninstance tab")
      .replace("Two(panel:tab.shape)", "Two(panel:other.shape)")
      .replace("chamber Tip(parts:[One,Two], pressurePa:65)", "")
      .replace("  chamber Main", `  chamber Left(parts:[One.L,Two.L], pressurePa:55, fill:@beforeInsert)
  chamber Right(parts:[One.R,Two.R], pressurePa:80)
  chamber Main`);
    const compiled = compileDslDocument(source);
    expect(compiled.diagnostics).toEqual([]);
    const [plan] = compiled.sewingAssemblies!;
    const [first, second] = plan.chambers[0].parts;
    expect(first.panel.instanceId).toBeTruthy();
    expect(first.panel.instanceId).not.toEqual(second.panel.instanceId);
    expect(first.panel.statementId).toEqual(second.panel.statementId);
    expect(plan.chambers.map(c => c.pressurePa)).toEqual(["55","80","120"]);
  });

  it("binds explicit match pairs by side and keeps reverse on the authored section", () => {
    const withMarks = bag.replace("I: Axis])", "I: Axis], marks:[notch:Notch])")
      .replace("b:[Back.A, Back.B]", "b:[reverse(Back.A), Back.B], match:[(Front.middle, Back.notch)]");
    const compiled = compileDslDocument(withMarks);
    expect(compiled.diagnostics).toEqual([]);
    const right = compiled.sewingAssemblies![0].seams.find(s => s.name === "Edge.R")!;
    expect(right.b.map(field => field.reverse)).toEqual([true,false]);
    expect(right.matches[0].map(m => [m.piece.name, m.name, m.side])).toEqual([
      ["Front","middle","R"], ["Back.R","notch",undefined],
    ]);
  });

  it.each(["color","panel","fabric","sew","piece","free","bothSides"])("allows %s as a scalar at a continuation boundary", name => {
    const source = `nui 1\nconst ${name}:number=1\nconst Answer:number=\n  ${name} + 2`;
    expect(compileFreshCanonicalText(source).status).toBe("valid");
  });

  it.each(["if (true) {\n  color\n} else {\n  2\n}", "(\n\n  color\n)"])("retains a lone scalar in %s", expression => {
    const text = "nui 1\nconst color:number=1\nconst Answer:number=" + expression;
    expect(compileFreshCanonicalText(text).status).toBe("valid");
  });

  it.each(["color + (2)", "color * (2)", "color +abs(2)"])("keeps an operator before parentheses in %s", expression => {
    const source = `nui 1\nconst color:number=1\nconst Answer:number=\n  ${expression}`;
    expect(compileFreshCanonicalText(source).status).toBe("valid");
  });

  it("reports the physical location of a reserved panel member", () => {
    const source = "nui 1\npanel Cut(\n   outline:[base:Segment],\n   marks:[module:End]\n)";
    expect(parseDsl(source).diagnostics).toContainEqual(expect.objectContaining({
      code: "reserved-module-identifier", line: 4, column: 11,
    }));
  });

  it("rejects putting separate left and right bags in one chamber even with identical fill timing", () => {
    const merged = bag.replace("chamber Tip(parts:[One,Two], pressurePa:65)", "")
      .replace("  chamber Main", "  chamber Tip(parts:[One,Two], pressurePa:65)\n  chamber Main");
    const result = compileDslDocument(merged);
    expect(result.diagnostics.map(d => d.code)).toContain("invalid-sewing-fill");
    expect(result.document).toBeNull();
  });

  it.each(["L", "R", "root"])("binds a flat insert section named %s by the receiver kind", field => {
    const flat = bag.replace("root: Root", field + ": Root")
      .replace("root:BaseSeam", "root:One." + field)
      .replace("chamber Tip(parts:[One,Two], pressurePa:65)", "free [One.rim]")
      .replace(/ {4}sew BaseSeam.*\n {4}sew Boundary.*\n/, "")
      .replace("piece Two(panel:tab.shape)", "");
    const compiled = compileDslDocument(flat);
    expect(compiled.diagnostics).toEqual([]);
    const plan = compiled.sewingAssemblies![0];
    expect(plan.chambers).toHaveLength(1);
    expect(plan.inserts.map(m => "piece" in m.root && m.root.name)).toEqual([field,field]);
    expect(plan.free.map(m => m.piece.name)).toEqual(["One.L","One.R"]);
  });

  it("keeps the same source-only declarations out of drawable geometry", () => {
    const before = compileDslDocument(bag.split("assembly 袋")[0]);
    const after = compileDslDocument(bag);
    expect(after.document!.elements.map(e => e.name)).toEqual(before.document!.elements.map(e => e.name));
    const canonical = compileFreshCanonicalText(bag);
    expect(canonical.status).toBe("valid");
    expect(canonical.currentCompiled.sewingAssemblies?.[0].pieces).toHaveLength(7);
  });

  const single = bag.split("assembly 袋")[0] + `assembly Toy(fabric:生地, front:Face) {
  piece Face(panel:BackPanel)
  piece Head(panel:BackPanel)
  sew TopJoin(a:[Face.A], b:[Head.A])
  sew Rest(a:[Face.B,Face.I], b:[Head.B,Head.I])
  chamber Body(parts:[Face,Head],pressurePa:120)
  piece Hair(panel:FrontPanel)
  insert Pin(root:Hair.L.A,into:TopJoin,rangeMm:[0,8])
  sew Centre(a:[Hair.L.B],b:[Hair.R.B])
  free [Hair.R.A]
}`;

  it("keeps the two halves of a shaped insert in one piece outside the chamber", () => {
    const compiled = compileDslDocument(single);
    expect(compiled.diagnostics).toEqual([]);
    const plan = compiled.sewingAssemblies![0];
    const hair = plan.pieces.find(p => p.name === "Hair")!;
    expect(hair.shapedInsert).toBe(true);
    expect(plan.chambers[0].parts).not.toContain(hair);
    expect(plan.seams.at(-1)!.a[0].piece).toBe(hair);
    expect(plan.seams.at(-1)!.b[0].piece).toBe(hair);
  });

  it("accepts adjoining roots on a single cut with no darts or seams", () => {
    const compiled = compileDslDocument(single.replace("sew Centre(a:[Hair.L.B],b:[Hair.R.B])",
      "insert Second(root:Hair.L.B,into:Rest,rangeMm:[0,8])\n  free [Hair.R.B]"));
    expect(compiled.diagnostics).toEqual([]);
    const plan = compiled.sewingAssemblies![0];
    expect(plan.inserts.map(r => r.name)).toEqual(["Pin", "Second"]);
    expect(plan.darts).toEqual([]);
    expect(plan.seams.map(s => s.name)).toEqual(["TopJoin", "Rest"]);
    expect(plan.chambers[0].parts.map(p => p.name)).toEqual(["Face", "Head"]);
  });

  it.each([
    ["free [Hair.R.A]", "free [Hair.L.A,Hair.R.A]", /二重/],
    ["free [Hair.R.A]", "insert Other(root:Hair.R.A,into:Rest,rangeMm:[0,8])", /自由端/],
    ["free [Hair.R.A]", "free [Hair.R.A]\n  insert Bad(root:Centre,into:Rest,rangeMm:[0,8])", /取付方法/],
    ["into:TopJoin", "into:Centre", /主室の布/],
    ["Face,Head]", "Face,Head,Hair]", /室に含まれ/],
    ["sew Centre(a:[Hair.L.B],b:[Hair.R.B])",
      "sew Mixed(a:[Hair.L.B],b:[Face.A])\n  free [Hair.R.B]", /同じ単布/],
    ["sew Centre(a:[Hair.L.B],b:[Hair.R.B])",
      "insert Second(root:Hair.R.B,into:Rest,rangeMm:[0,8])\n  free [Hair.L.B]", /複数挟み込む/],
    ["sew Centre(a:[Hair.L.B],b:[Hair.R.B])",
      "piece Twin(panel:FrontPanel)\n  insert Two(root:Twin.L.A,into:Rest,rangeMm:[0,8])\n" +
      "  sew Across(a:[Hair.L.B],b:[Twin.R.B])\n  free [Twin.L.B,Twin.R.A,Hair.R.B]", /同じ単布/],
  ] as const)("rejects invalid single-layer assignment %s → %s", (from, to, message) => {
    const compiled = compileDslDocument(single.replace(from, to));
    expect(compiled.diagnostics.some(d => message.test(d.message))).toBe(true);
    expect(compiled.sewingAssemblies ?? []).toHaveLength(0);
  });

  it.each([
    ["sew Boundary", "sew BaseSeam", "source-namespace-collision"],
    ["middle: Notch", "module: Notch", "reserved-module-identifier"],
    ["Front,Back", '"Front","Back"', "invalid-sewing-reference"],
    ["Front.A, Front.B", '"Front.A","Front.B"', "invalid-sewing-reference"],
    ["b:[Back.A, Back.B]", "b:[Back.A, Back.B], match:[(Front.middle,,Back.notch)]", "invalid-sewing-reference"],
    ["b:[Back.A, Back.B]", "b:[Back.A, Back.B], match:[([Front.middle,Back.notch])]", "invalid-sewing-reference"],
    ["tab.shape", "tab.Cut", "invalid-sewing-reference"],
    ["Front.middle", "Front.A", "invalid-sewing-reference"],
    ["front:Front", "front:Back", "ambiguous-sewing-side"],
    ["Back.R.I", "Back.L.I", "duplicate-sewing-section"],
    ["Front,Back", "Front,Back,Back.L", "invalid-sewing-chamber"],
    ["pressurePa:65", "pressurePa:65,fill:@afterSewing", "invalid-sewing-fill"],
    ["[Front.A, Front.B]", "[Front.A]", "unassigned-sewing-section"],
    ["middle: Notch", "A: Notch", "duplicate-panel-member"],
    ["[Top, Base]", "[Top]", "invalid-sewing-statement"],
    ["center:Front.middle", "center:Front.middle, rangeMm:[1,2]", "invalid-sewing-statement"],
    ["weftDeg:0", "weftDeg:0,weftDeg:90", "duplicate-sewing-argument"],
    ["weftDeg:0", "degrees:0", "unknown-sewing-argument"],
  ])("rejects %s → %s", (from, to, code) => {
    const compiled = compileDslDocument(bag.replace(from, to));
    expect(compiled.diagnostics.map(d => d.code)).toContain(code);
    expect(compiled.document).toBeNull();
  });

  it("rejects duplicate assembly names in one source", () => {
    const duplicate = bag + "\n" + bag.slice(bag.indexOf("assembly 袋"));
    expect(compileDslDocument(duplicate).diagnostics.map(d => d.code)).toContain("source-namespace-collision");
  });

  it("projects diagnostics onto the physical lines of a multiline panel", () => {
    const source = bag.replace("middle: Notch", "A: Notch");
    const problem = parseDsl(source).diagnostics.find(d => d.code === "duplicate-panel-member")!;
    const { from, to } = problem.physicalSpan!.segments[0];
    const lines = source.slice(0, from).split("\n");
    expect([problem.line, problem.column]).toEqual([lines.length, lines.at(-1)!.length + 1]);
    expect([from,to]).toEqual([source.indexOf("A: Notch"), source.indexOf("A: Notch")+1]);
  });

  it.each(["piece X(panel:Outer)", "bothSides {\n}", "module X() {\n  " + fabric + "\n}",
    "assembly X(front:F,fabric:C) {\n  bothSides {\n    bothSides {\n    }\n  }\n}",
    "assembly X(front:F,fabric:C) {\n  point P = coordinate(x:1, y:2)\n}"])("checks scope of %s", source => {
    expect(parseDsl("nui 1\n" + source).diagnostics.map(d => d.code)).toContain("invalid-sewing-placement");
  });
});

const pairedWaist = bag
  .replace("panel FrontPanel(", "panel FrontPanel(internal:[waist:Upper],")
  .replace("    sew Edge", "    dart Fold(diamond:Front.waist)\n    sew Edge");

it("keeps internal paths out of outline ownership and selects each half per piece", () => {
  const doc = compileDslDocument(pairedWaist);
  expect(doc.diagnostics).toEqual([]);
  const plan = doc.sewingAssemblies![0];
  expect(plan.darts).toEqual([]);
  expect(plan.diamonds.map(d => [d.name, d.diamond.piece.name, d.diamond.side])).toEqual([
    ["Fold.L", "Front", "L"], ["Fold.R", "Front", "R"]
  ]);
});

it.each([
  ["diamond:Front.waist,left:Front.A,right:Front.B", /併用/],
  ["left:Front.A", /left.*right.*diamond/],
  ["bend:0", /left.*right.*diamond/],
  ["diamond:Front.middle", /internal/],
  ["diamond:Front.A", /internal/],
  ["diamond:Front.waist,diamond:Front.waist", /重複/],
  ["left:Front.waist,right:Front.B", /outline/]
])("rejects incompatible dart fields %s", (fields, diagnostic) => {
  expect(compileDslDocument(pairedWaist.replace("diamond:Front.waist", fields))
    .diagnostics.map(d => d.message).join("\n")).toMatch(diagnostic);
});

it("checks member names, repeated uses, side selectors, chamber and member roles", () => {
  for (const [source, error] of [
    [pairedWaist.replace("waist:Upper", "A:Upper"), /重複/],
    [pairedWaist.replace("waist:Upper", "middle:Upper"), /重複/],
    [pairedWaist.replace("    sew Edge", "    dart Again(diamond:Front.waist)\n    sew Edge"), /二重/],
    [pairedWaist.replace("Front.waist", "Front.L.waist"), /二重/],
    [pairedWaist.replace("  bothSides {", "  dart Missing(diamond:Front.waist)\n  bothSides {"), /左右/],
    [pairedWaist.replace("Front.A,", "Front.waist,"), /outline/],
    [pairedWaist.replace("    sew Edge", "    free [Front.waist]\n    sew Edge"), /outline/],
    [pairedWaist.replace("panel Cut(", "panel Cut(internal:[waist:Root],").replace("Front.waist", "One.waist"), /主室/],
  ] as const) {
    expect(compileDslDocument(source).diagnostics.map(d => d.message).join("\n")).toMatch(error);
  }
});
