// Authored equivalent controls for the real Canvas pointer cases. Expected
// display strings are pinned and checked with the persistent Rust evaluator.
const points = [
  "nui 1",
  "point A = coordinate(x: 0, y: 0)",
  "point B = coordinate(x: 100, y: 0)"
];
const readout = 'text Readout = label(text: "direct=${Bend.length} current=${Current} target=${Target}", anchor: (0, -20), size: 3)';
const endpoint = (length: number) => [
  ...points,
  "line Walk = segment(start: A, end: B)",
  `curve Bend = bezier(start: A, startAngle: 0, startLength: ${length}, end: B, endAngle: 0, endLength: 20)`,
  "const Current: number = Bend.length",
  "const Target: number = 120",
  readout
].join("\n");
const intermediate = (outgoing: number) => [
  ...points,
  "point Middle = coordinate(x: 50, y: 15)",
  `curve Bend = bezier(start: A, startAngle: 0, startLength: 25, end: B, endAngle: 0, endLength: 20, intermediates: [knot(point: Middle, angle: 0, incoming: 10, outgoing: ${outgoing})])`,
  'text Readout = label(text: "middle=${Bend.length}", anchor: (0, -20), size: 3)'
].join("\n");

export const issue1705HandleOracle = {
  zero: { source: endpoint(0), expected: "direct=100 current=100 target=120" },
  negative: { source: endpoint(-30), expected: "direct=110.273 current=110.273 target=120" },
  middleBefore: { source: intermediate(10), expected: "middle=105.277" },
  middleAfter: { source: intermediate(26), expected: "middle=105.626" }
};
