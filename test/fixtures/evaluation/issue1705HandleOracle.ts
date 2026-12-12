// Authored equivalent controls for the real Canvas pointer cases. Expected
// display strings are pinned and checked with the persistent Rust evaluator.
const points = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 100, y: 0)"
];
const endpoint = (length: number, bendLength: "Bend.length" | "Bend#length") => [
  ...points,
  "line Walk = segment(start: A, end: B)",
  `curve Bend = bezier(start: A, startAngle: 0, startLength: ${length}, end: B, endAngle: 0, endLength: 20)`,
  `const Current: number = ${bendLength}`,
  "const Target: number = 120",
  `text Readout = label(text: "direct=\${${bendLength}} current=\${Current} target=\${Target}", anchor: (0, -20), size: 3)`
].join("\n");
const intermediate = (outgoing: number, bendLength: "Bend.length" | "Bend#length") => [
  ...points,
  "point Middle = coordinate(x: 50, y: 15)",
  `curve Bend = bezier(start: A, startAngle: 0, startLength: 25, end: B, endAngle: 0, endLength: 20, intermediates: [knot(point: Middle, angle: 0, incoming: 10, outgoing: ${outgoing})])`,
  `text Readout = label(text: "middle=\${${bendLength}}", anchor: (0, -20), size: 3)`
].join("\n");

const handleOracle = (bendLength: "Bend.length" | "Bend#length") => ({
  zero: { source: endpoint(0, bendLength), expected: "direct=100 current=100 target=120" },
  negative: { source: endpoint(-30, bendLength), expected: "direct=110.273 current=110.273 target=120" },
  middleBefore: { source: intermediate(10, bendLength), expected: "middle=105.277" },
  middleAfter: { source: intermediate(26, bendLength), expected: "middle=105.626" }
});

export const issue1705HandleOracle = handleOracle("Bend.length");
export const issue1705AuthoredHandleOracle = handleOracle("Bend#length");
