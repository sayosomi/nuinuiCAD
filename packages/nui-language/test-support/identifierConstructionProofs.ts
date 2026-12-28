/** Independent authored programs for each construction signature. The labels
 * explicitly name public argument roles; changing the registry does not
 * generate a passing case. The oracle derives physical ranges from our
 * independently authored, unique identifier spellings, never the index. */
export type IdentifierConstructionProof = {
  id: string;
  source: string;
  roles: readonly string[];
  readOnly?: readonly string[];
  knownExternalGap?: readonly string[];
  identifiers?: readonly string[];
  base?: string;
};
const construction = (id: string, source: string, labels: string, aliases: readonly string[] = []): IdentifierConstructionProof => ({
  id: "construction." + id + "." + labels.replace(/ /g, "-"),
  source,
  roles: [id, ...aliases].flatMap(prefix => labels.split(" ").filter(Boolean).map(label => `argument.${prefix}.${label}`))
});
export const identifierConstructionBase = [
  "nui 1", "const N: number = 2", "const Flag: boolean = true", 'const S: string = "abc"',
  "const Side: choice(left,right) = @left", "const OffsetSide: choice(right,left) = @left",
  "const CurveSide: choice(convex,concave) = @convex",
  "const Direction: choice(counterclockwise,clockwise) = @counterclockwise",
  "const Tangent: choice(external,internal) = @external",
  "point P=coordinate(x:0,y:0)", "point Q=coordinate(x:20,y:0)", "point R=coordinate(x:10,y:10)",
  "line Edge=segment(start:P,end:Q)", "line Cross=segment(start:Q,end:R)", "curve Curve=bezier(start:P,end:Q)",
  "arc Circle=arc(center:P,radius:5,start:0,end:360)",
  "arc OtherCircle=arc(center:Q,radius:5,start:0,end:360)"
].join("\n");

export const identifierConstructionProofs: readonly IdentifierConstructionProof[] = [
  construction("point.coordinate", "point Result=coordinate(x:N,y:N)", "x y"),
  construction("point.from", "point Result=from(source:P)", "source"),
  construction("point.offset", "point Result=offset(from:P,dx:N,dy:N)", "from dx dy"),
  construction("point.polar", "point Result=polar(from:P,angle:N,distance:N)", "from angle distance"),
  construction("point.between", "point Result=between(start:P,end:Q,distance:N)", "start end distance"),
  construction("point.between", "point Result=between(start:P,end:Q,ratio:N)", "ratio"),
  construction("point.onLine", "point Result=onLine(from:Edge#start,distance:N)", "from distance"),
  construction("point.onLine", "point Result=onLine(from:Edge#start,ratio:N)", "ratio"),
  construction("point.intersection", "point Result=intersection(line1:Edge,line2:Cross,index:N,extensions:Flag)", "line1 line2 index extensions"),
  construction("point.tangentOffset", "point Result=tangentOffset(line:Edge,base:P,angle:N,distance:N)", "line base angle distance"),
  construction("point.tangentOffset", "point Result=tangentOffset(line:Curve,base:P,curveSide:CurveSide,distance:N)", "curveSide"),
  construction("point.bezierExtremePoint", "point Result=bezierExtremePoint(source:Curve,segmentIndex:N,direction:N)", "source segmentIndex direction"),
  construction("point.bezierBulgePoint", "point Result=bezierBulgePoint(source:Curve,segmentIndex:N)", "source segmentIndex"),
  construction("line.segment", "line Result=segment(start:P,end:Q)", "start end"),
  construction("line.from", "line Result=from(source:Edge)", "source"),
  construction("line.polar", "line Result=polar(start:P,angle:N,length:N)", "start angle length"),
  construction("line.commonTangent", "line Result=commonTangent(first:Circle,second:OtherCircle,kind:Tangent,side:Side)", "first second kind side"),
  construction("line.offset", "line Result=offset(sources:[Edge,Cross],distance:N,side:OffsetSide,closed:Flag,suppressTrimWarnings:Flag)", "sources distance side closed suppressTrimWarnings"),
  construction("line.join", "line Result=join(paths:[Edge,Cross],closed:Flag)", "paths closed"),
  construction("line.polyline", "line Result=polyline(points:[P,Q,R],closed:Flag)", "points closed"),
  construction("line.split", "line Result=split(source:Edge,at:P)", "source at"),
  construction("line.mirrorCopy", "line Result=mirrorCopy(axis1:P,axis2:Q,baseLines:[Edge,Cross])", "axis1 axis2 baseLines"),
  construction("path.from", "path Result=from(source:Curve)", "source"),
  construction("curve.bezier", "curve Result=bezier(start:P,end:Q,startAngle:N,startLength:N,endAngle:N,endLength:N,intermediates:[knot(point:R,angle:N,incoming:N,outgoing:N)])", "start end startAngle startLength endAngle endLength intermediates"),
  construction("arc.arc", "arc Result=arc(center:P,radius:N,start:N,end:N,direction:Direction)", "center radius start end direction"),
  construction("arc.through", "arc Result=through(point1:P,point2:Q,point3:R,start:N,end:N)", "point1 point2 point3 start end"),
  construction("arc.corner", "arc Result=corner(end1:Edge#end,end2:Cross#start,radius:N,index:N)", "end1 end2 radius index"),
  construction("text.label", "text Result=label(text:S,anchor:P,size:N,angleDeg:N,anchorPosition:@topLeft)", "text anchor size angleDeg"),
  construction("image.image", "image Result=image(source:S,origin:P,naturalWidthPx:N,naturalHeightPx:N,sourceDpi:N,targetPixelsPerMm:N,scale:N,angleDeg:N,mirrorX:Flag)", "source origin naturalWidthPx naturalHeightPx sourceDpi targetPixelsPerMm scale angleDeg mirrorX"),
  { id: "mutation.edge", source: "edge [Edge#end,Cross#start](index:N)",
    roles: ["argument.transformation.edge.index", "argument.mutation.edge.index", "argument.mutation.edge.end1", "argument.mutation.edge.end2", "statement.transformation.target"] },
  { id: "mutation.extend", source: "extend Edge#end(to:P)",
    roles: ["argument.transformation.extend.to", "argument.mutation.extend.to", "argument.mutation.extend.end"] },
  { ...construction("transformation.move", "move [Edge,Cross](from:P,to:Q,scale:N,angleDeg:N,mirrorX:true)", "from to scale angleDeg", ["mutation.move"]),
    roles: ["argument.transformation.move.from","argument.transformation.move.to","argument.transformation.move.scale","argument.transformation.move.angleDeg",
      "argument.mutation.move.from","argument.mutation.move.to","argument.mutation.move.scale","argument.mutation.move.angleDeg","argument.mutation.move.targets"] },
  { ...construction("transformation.mirrorMove","mirrorMove [Edge,Cross](axis1:P,axis2:Q)","axis1 axis2",["mutation.mirrorMove"]),
    roles: ["argument.transformation.mirrorMove.axis1","argument.transformation.mirrorMove.axis2","argument.mutation.mirrorMove.axis1","argument.mutation.mirrorMove.axis2","argument.mutation.mirrorMove.targets"] },
  { id: "mutation.reverse", source: "reverse Edge()", roles: ["argument.mutation.reverse.target"] },
  { id: "generated.extract", source: "extract Result(source:Edge,parts:[Part:P..Q])", roles: ["generated.extract.source","generated.extract.parts","statement.extract.interval-endpoints"] },
  { id: "generated.transformCopy", source: "transformCopy Result(startPoint:P,endPoint:Q,scale:N,angleDeg:N,mirrorX:Flag,parts:[Part:Edge])",
    roles: ["generated.transformCopy.startPoint","generated.transformCopy.endPoint","generated.transformCopy.scale","generated.transformCopy.angleDeg","generated.transformCopy.mirrorX","statement.extract.member-source"] },
  { id: "control.if", source: "if (Flag) {\npoint Result=offset(from:P,dx:N,dy:N)\n}", roles: ["argument.if..condition"] },
  { id: "control.for", source: "for v in range(min:N,max:N,step:N) {\npoint Result=coordinate(x:v,y:N)\n}",
    roles: ["argument.for..min","argument.for..max","argument.for..step","argument.for..variable","statement.element.for-binder"] }
];

const builtin = (name: string, signature: number, arity: number, source: string, resultType: string = "number"): IdentifierConstructionProof => ({
  id: `builtin.${name}.${signature}`,
  source: `const Result: ${resultType} = ${source}`,
  roles: Array.from({ length: arity }, (_, ordinal) => `builtin.${name}.${signature}.${ordinal}`)
});
export const identifierBuiltinProofs: readonly IdentifierConstructionProof[] = [
  builtin("abs",0,1,"abs(N)"), builtin("min",0,2,"min(N,N)"), builtin("max",0,2,"max(N,N)"),
  builtin("sqrt",0,1,"sqrt(N)"), builtin("round",0,1,"round(N)"), builtin("round",1,2,"round(N,N)"),
  builtin("floor",0,1,"floor(N)"), builtin("floor",1,2,"floor(N,N)"), builtin("ceil",0,1,"ceil(N)"),
  builtin("ceil",1,2,"ceil(N,N)"), builtin("roundTo",0,2,"roundTo(N,N)"), builtin("isClose",0,3,"isClose(N,N,N)","boolean"),
  builtin("sin",0,1,"sin(N)"), builtin("cos",0,1,"cos(N)"), builtin("tan",0,1,"tan(N)"),
  builtin("asin",0,1,"asin(N)"), builtin("acos",0,1,"acos(N)"), builtin("atan",0,1,"atan(N)"),
  builtin("atan2",0,2,"atan2(N,N)"), builtin("spreadAngle",0,2,"spreadAngle(length:N,spread:N)"),
  builtin("string",0,1,"string(Side)","string"), builtin("nameOf",0,1,"nameOf(P)","string"),
  builtin("sourceName",0,1,"sourceName(N)","string?"),
  builtin("distance",0,2,"distance(P,Q)"), builtin("angle",0,2,"angle(P,Q)"),
  builtin("pathDistance",0,3,"pathDistance(path:Edge,point1:P,point2:Q)"),
  builtin("tangentAngle",0,2,"tangentAngle(path:Curve,point:P)"),
  builtin("lineDistance",0,2,"lineDistance(P,Edge)"),
  builtin("lineAngle",0,2,"lineAngle(Edge#start,Cross#end)")
];

export const identifierStructuredProofs: readonly IdentifierConstructionProof[] = [
  {
    id: "structure.namespace-sets-output",
    base: "nui 1",
    source: [
      "const Spacing: number = 2",
      "layer Draft", "style Ink {", "  width: 2px,", "}",
      "namespace Part {",
      "  point Origin=coordinate(x:0,y:0)",
      "  line Outline[Ink] in Draft=segment(start:Origin,end:(20,0))",
      "}",
      "group Piece = [Part::Origin, Part::Outline]", "group Wild = Part::*", "group All = [Piece, Wild]",
      "apply All(layer: Draft,style: Ink)",
      "layout Page(scale: Spacing) {", "  place All(origin: Part::Origin,at:(Spacing,0))", "}",
      "print PrintResult(layout:Page,layers:[Draft],paper:a4,overlap:Spacing)",
      "svg SvgResult(layout:Page,layers:[Draft],margin:Spacing)"
    ].join("\n"),
    identifiers: ["Spacing","Draft","Ink","Part","Origin","Outline","Piece","Wild","All","Page","PrintResult","SvgResult"],
    roles: ["statement.namespace.name","statement.geometrySet.name","statement.geometrySet.member-reference","statement.geometrySet.namespace-wildcard",
      "statement.geometrySetApply.target","statement.geometrySetApply.layer-reference","statement.geometrySetApply.style-reference",
      "statement.layerDeclaration.name","statement.modifierDefinition.name","statement.element.style","statement.element.layer",
      "statement.layout.name","statement.layout.placement","statement.print.name","statement.print.layout","statement.print.layers","statement.print.scale",
      "statement.svg.name","statement.svg.layout","statement.svg.layers","statement.svg.scale","statement.place.group-reference","statement.place.placement-expression",
      "lexical.namespace","lexical.geometrySet","lexical.layer","lexical.style","lexical.layout","lexical.print","lexical.svg","semantic.modifier","semantic.source"]
  },
  {
    id: "structure.module-record-export",
    base: "nui 1",
    source: [
      "record Dimensions(widthValue:number=2, heightValue:number=3) {",
      "  const doubled:number=self.widthValue*2", "}",
      "const Data:Dimensions=Dimensions(widthValue:4,heightValue:5)",
      "point Origin=coordinate(x:0,y:0)",
      "module Maker(Input:Dimensions, Base:point) {",
      "  point Out=offset(from:Base,dx:Input.doubled,dy:Input.heightValue)",
      "  const Read:number=Input.widthValue", "  export { Public: Out }", "}",
      "instance Use=Maker(Input:Data,Base:Origin)",
      "point Copy=offset(from:Use.Public,dx:Data.widthValue,dy:Data.heightValue)"
    ].join("\n"),
    identifiers: ["Dimensions","widthValue","heightValue","doubled","Data","Origin","Maker","Input","Base","Out","Read","Public","Use","Copy"],
    roles: ["statement.recordDefinition.name","statement.recordDefinition.field","statement.recordDefinition.computed-field",
      "statement.recordComputedField.name","statement.recordComputedField.initializer","statement.typedDeclaration.type",
      "statement.moduleDefinition.name","statement.moduleDefinition.parameter","statement.moduleInstance.name","statement.moduleInstance.callee",
      "statement.moduleInstance.argument-value","statement.moduleExportBlock.public-name","statement.moduleExportBlock.target-path",
      "scalar.referenceAccess.receiver","scalar.referenceAccess.member","lexical.moduleDefinition","lexical.moduleInstance","lexical.recordDefinition",
      "lexical.recordValue","semantic.recordType","semantic.recordValue","semantic.recordField","semantic.module",
      "module.moduleDefinition","module.moduleInstance","module.moduleSource","module.moduleExportSlot",
      "moduleParameterField.name","moduleParameterField.recordTypeReference","recordField.name",
      "moduleArgumentField.value","exportEntryField.name","exportEntryField.referenceOperand","exportEntryField.targetSegments"]
  },
  {
    id: "structure.scalar-control-and-collection",
    base: "nui 1",
    source: [
      "const Count:number=2", "const Flag:boolean=true", "const Mode:choice(left,right)=@left",
      "const Series:number[]=[Count,3]", "const Picked:number=Series[Count-2]",
      "const Optional:number?=Count",
      "const Matched:number=match Optional { none => Count some Bound => Bound+Count }",
      "const ChoiceValue:number=match Mode { @left => Count @right => Picked }",
      "const Result:number=if (Flag) { (-Count+Picked) } else { Matched+ChoiceValue }",
      "point Origin=coordinate(x:0,y:0)", "point Shift=offset(from:Origin+(Count,Count),dx:Result,dy:Count)"
    ].join("\n"),
    identifiers: ["Count","Flag","Mode","Series","Picked","Optional","Matched","Bound","ChoiceValue","Result","Origin","Shift"],
    roles: ["statement.typedDeclaration.name","statement.typedDeclaration.initializer","scalar.reference.name-or-local-argument",
      "scalar.collectionIndex.collection","scalar.collectionIndex.index","scalar.unary.operand","scalar.binary.left","scalar.binary.right",
      "scalar.pointOffset.point","scalar.pointOffset.dx","scalar.pointOffset.dy","scalar.group.expression",
      "scalar.valueIf.condition","scalar.valueIf.then","scalar.valueIf.else","scalar.valueMatch.scrutinee","scalar.valueMatch.arm-expression",
      "typed.reference.binding","typed.collectionIndex.collection","typed.collectionIndex.index","typed.unary.operand","typed.binary.left","typed.binary.right",
      "typed.group.expression","typed.valueIf.condition","typed.valueIf.then","typed.valueIf.else","typed.valueMatch.scrutinee","typed.valueMatch.arm-expression",
      "scalar.valueMatch.binder","typed.valueMatch.binder","matchArmField.binder",
      "lexical.typedDeclaration","semantic.typed","matchArmField.expression"]
  },
  {
    id: "structure.carry",
    base: "nui 1",
    source: [
      "const Step:number=2",
      "for i in range(min:0,max:2,step:1) carry Sum:number=Step {",
      "  next Sum=Sum+Step", "}",
      "const Count:number=Sum"
    ].join("\n"),
    identifiers: ["Step","Sum","Count","i"],
    roles: ["statement.element.carry","statement.next.carry-target","statement.next.expression",
      "lexical.carry","carryField.name","carryField.initializer"]
  }
];

export const identifierAdditionalStructuredProofs: readonly IdentifierConstructionProof[] = [
  {
    id: "structure.qualified-values-properties",
    base: "nui 1",
    source: [
      "const Ratio:number=2", "namespace Area {",
      "  point Start=coordinate(x:0,y:0)", "  line Edge=polar(start:Start,angle:0,length:Ratio)", "}",
      "const Length:number=Area::Edge#length", "const InputLength:number=Area::Edge#input#length",
      "record Pack(values:number[], label:string)",
      'const Data:Pack=Pack(values:[Ratio,3],label:"caption")',
      "module RecordRead(Input:Pack) {", "  const Indexed:number=Input.values[0]", "  export { IndexValue:Indexed }", "}", "instance Probe=RecordRead(Input:Data)",
      "const Maybe:Pack?=Data", "const Label:string?=Maybe?.label",
      "point Reader=offset(from:Area::Edge#end,dx:Length+InputLength+Probe.IndexValue,dy:0)"
    ].join("\n"),
    identifiers: ["Ratio","Area","Start","Edge","Length","InputLength","Pack","values","label","Data","RecordRead","Input","Indexed","IndexValue","Probe","Maybe","Label","Reader"],
    roles: ["scalar.geometryProperty.geometry-owner","typed.geometryProperty.geometry-owner",
      "scalar.recordFieldCollectionIndex.receiver","scalar.recordFieldCollectionIndex.field",
      "scalar.optionalMember.receiver","scalar.optionalMember.member","typed.optionalMember.receiver","typed.optionalMember.member",
      "lexical.geometry","semantic.element","statement.element.name","statement.element.argument"]
  },
  {
    id: "structure.public-layer-and-direct-const",
    base: "nui 1",
    source: [
      "module Maker(Width:number=3) {",
      "  layer Sewing", "  point Origin=coordinate(x:0,y:0)",
      "  line Rail in Sewing=segment(start:Origin,end:(Width,0))",
      "  export { layer PublicLayer: layer Sewing, PublicRail: Rail, const Count:number=Width }",
      "}",
      "instance Shape=Maker()", "point Tip=offset(from:Shape.PublicRail#end,dx:Shape.Count,dy:0)",
      "layout Page {", "  place Shape(at:(0,0))", "}", "svg Result(layout:Page,layers:[Shape.PublicLayer])"
    ].join("\n"),
    identifiers: ["Maker","Width","Sewing","Origin","Rail","PublicLayer","PublicRail","Shape","Tip","Page","Result"],
    roles: ["statement.moduleExportBlock.layer-slot","statement.layerDeclaration.public-layer",
      "moduleParameterField.defaultValue","exportEntryField.moduleBodyPath","module.documentBinding"]
  },
  {
    id: "structure.named-instance-view",
    base: "nui 1",
    source: [
      "module Maker() {", "  point Origin=coordinate(x:2,y:3)", "  export { Public: Origin }", "}",
      "module Reader(Input: instance Maker) {", "  point Shift=offset(from:Input.Public,dx:1,dy:2)", "}",
      "instance Producer=Maker()", "instance Consumer=Reader(Input:Producer)"
    ].join("\n"),
    identifiers: ["Maker","Origin","Public","Reader","Input","Shift","Producer","Consumer"],
    roles: ["moduleParameterField.instanceViewReference"]
  },
  {
    id: "structure.extract-style-layer",
    base: "nui 1",
    source: [
      "const Paint:string=\"#ff0000\"", "style Guide {", " color: Paint,", "}", "layer Draft",
      "point A=coordinate(x:0,y:0)", "point B=coordinate(x:20,y:0)",
      "line Rail=segment(start:A,end:B)",
      "extract Slice(source:Rail,parts:[Part[Guide] in Draft:A..B])",
      "transformCopy Mirror(startPoint:A,endPoint:B,parts:[Copy[Guide] in Draft:Slice.Part])",
      "point End=offset(from:Mirror.Copy#end,dx:1,dy:0)"
    ].join("\n"),
    identifiers: ["Paint","Guide","Draft","A","B","Rail","Slice","Part","Mirror","Copy","End"],
    roles: ["generated.transformCopy.parts","statement.extract.name","statement.extract.member-name","statement.extract.layer","statement.extract.style",
      "statement.element.generated-member","lexical.extract","statement.modifierProperty.property-expression",
      "intervalPartField.name","intervalPartField.modifierNames","intervalPartField.layerReference","intervalPartField.left","intervalPartField.right",
      "sourcePartField.name","sourcePartField.modifierNames","sourcePartField.layerReference","sourcePartField.source","modifierPropertyField.value"]
  },
  {
    id: "structure.collection-for",
    base: "nui 1",
    source: [
      "const Values:number[]=[1,2,3]",
      "for Item in Values {", "  point Drawn=coordinate(x:Item,y:0)", "}",
      "const Mapped:number[]=for Leaf in Values { Leaf+1 }"
    ].join("\n"),
    identifiers: ["Values","Item","Drawn","Mapped","Leaf"],
    roles: ["statement.element.for-source"]
  }
];

export const identifierIndexedAndLocalProofs: readonly IdentifierConstructionProof[] = [
  {
    id:"structure.loop-member",
    base:"nui 1",
    source:["const Index:number=0","for Item in range(min:0,max:1,step:1) {"," point Mark=coordinate(x:Item,y:0)","}","const Result:number=Mark[Index].loop.Item"].join("\n"),
    identifiers:["Index","Item","Mark","Result"],
    roles:["typed.loopMember.geometry-owner","typed.loopMember.binder","typed.loopMember.index"]
  },
  {
    id: "structure.indexed-record-field",
    base: "nui 1",
    source: [
      "record Bundle(xs:number[])","const Index:number=0","const Items:Bundle[]=[Bundle(xs:[2,3])]",
      "const Result:number=Items[Index].xs[Index]"
    ].join("\n"),
    identifiers: ["Bundle","Index","Items","xs","Result"],
    roles: ["scalar.referenceAccess.index","scalar.recordFieldCollectionIndex.index"]
  },
  {
    id: "structure.indexed-geometry",
    base: "nui 1",
    source: [
      "const Index:number=0","for i in range(min:0,max:1,step:1) {"," point Mark=coordinate(x:i,y:0)","}",
      "const Result:number=Mark[Index]#x"
    ].join("\n"),
    identifiers: ["Index","i","Mark","Result"],
    roles: ["scalar.geometryProperty.index","typed.geometryProperty.index"]
  },
  {
    id: "structure.module-iteration",
    base: "nui 1",
    source: [
      "module Maker() {"," for Loop in range(min:0,max:2,step:1) {","   point Mark=coordinate(x:Loop,y:0)"," }","}",
      "instance Use=Maker()"
    ].join("\n"),
    identifiers: ["Maker","Loop","Mark","Use"],
    roles: ["module.moduleIteration"]
  },
  {
    id: "structure.record-default",
    base: "nui 1",
    source: [
      "const Initial:number=3","record Config(amount:number=Initial)","const Data:Config=Config()",
      "point Result=coordinate(x:Data.amount,y:Initial)"
    ].join("\n"),
    identifiers: ["Initial","Config","amount","Data","Result"],
    roles: ["recordField.defaultInitializer"]
  }
];
