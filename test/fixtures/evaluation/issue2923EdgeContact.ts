/** Two straight offset paths meet at their common start, but their tangent
 * extensions overlap. The mirrored result must remain available at every
 * translated placement. The actual seam case uses this same topology. */
export const issue2923EdgeRoot = [
  "nui 1", 'import "./lib.nui" as lib',
  "point Base = coordinate(x: 10, y: 20)",
  "instance Piece = lib::Contact(base: Base)"
].join("\n");

export const issue2923EdgeLibrary = [
  "nui 1",
  "export module Contact(base:point) {",
  "  line SourceA = segment(start: base + (1.6,-1.2), end: base + (4.6,2.8))",
  "  line SourceB = segment(start: base + (-1.6,1.2), end: base + (-4.6,-2.8))",
  "  line SideA = offset(sources:[SourceA], distance:2, side:@left)",
  "  line SideB = offset(sources:[SourceB], distance:2, side:@left)",
  "  edge [SideA#start,SideB#start](index:0)",
  "  line Mirrored = mirrorCopy(axis1:base,axis2:base + (0,10),baseLines:[SideA,SideB])",
  "  export { first:SideA, second:SideB, mirror:Mirrored }",
  "}"
].join("\n");
