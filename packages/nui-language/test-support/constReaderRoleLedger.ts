/** Authored role witnesses, independent of the compiler inventory.
 * One producer at a time is changed to an equivalent identity-free value.
 * Supplemental typed roles are not counted as construction registry rows. */
export const readerProducers={
 A:["point A = coordinate(x: 0, y: 0)","const A: point = coordinate(x: 0, y: 0)"],
 B:["point B = coordinate(x: 10, y: 0)","const B: point = coordinate(x: 10, y: 0)"],
 C:["point C = coordinate(x: 10, y: 10)","const C: point = coordinate(x: 10, y: 10)"],
 Rim:["point Rim = coordinate(x: 2, y: 0)","const Rim: point = coordinate(x: 2, y: 0)"],
 To:["point To = coordinate(x: 5, y: 9)","const To: point = coordinate(x: 5, y: 9)"],
 Cut:["point Cut = coordinate(x: 5, y: 0)","const Cut: point = coordinate(x: 5, y: 0)"],
 AB:["line AB = segment(start: A, end: B)","const AB: line = segment(start: A, end: B)"],
 BC:["line BC = segment(start: B, end: C)","const BC: line = segment(start: B, end: C)"],
 CD:["line CD = segment(start: (5,-5), end: (5,5))","const CD: line = segment(start: (5,-5), end: (5,5))"],
 Guide:["curve Guide = bezier(start: A, end: B, startAngle: 90,startLength:5,endAngle:90,endLength:5)","const Guide: path = bezier(start: A, end: B, startAngle: 90,startLength:5,endAngle:90,endLength:5)"],
 Circle1:["arc Circle1 = arc(center: A,radius:2,start:0,end:360)","const Circle1: path = arc(center: A,radius:2,start:0,end:360)"],
 Circle2:["arc Circle2 = arc(center: B,radius:2,start:0,end:360)","const Circle2: path = arc(center: B,radius:2,start:0,end:360)"]
} as const;
export const constReaderCases=[
 ["point.from.source","A","point Probe = from(source: A)"],
 ["point.offset.from","A","point Probe = offset(from: A, dx: 2, dy: 3)"],
 ["point.polar.from","A","point Probe = polar(from: A, angle: 30, distance: 5)"],
 ["point.between.start","A","point Probe = between(start: A,end:B,ratio:0.5)"],
 ["point.between.end","B","point Probe = between(start: A,end:B,distance:3)"],
 ["point.onLine.from","AB","point Probe = onLine(from: AB#start,distance:3)"],
 ["point.intersection.line1","AB","point Probe = intersection(line1:AB,line2:CD)"],
 ["point.intersection.line2","CD","point Probe = intersection(line1:AB,line2:CD)"],
 ["point.tangentOffset.base","A","point Probe = tangentOffset(line:AB,base:A,angle:30,distance:3)"],
 ["point.tangentOffset.line","AB","point Probe = tangentOffset(line:AB,base:A,angle:30,distance:3)"],
 ["point.tangentOffset.line:arc","Circle1","point Probe = tangentOffset(line:Circle1,base:Rim,angle:30,distance:3)"],
 ["point.bezierExtremePoint.source","Guide","point Probe = bezierExtremePoint(source: Guide,segmentIndex:0,direction:90)"],
 ["point.bezierBulgePoint.source","Guide","point Probe = bezierBulgePoint(source: Guide,segmentIndex:0)"],
 ["line.from.source","AB","line Probe = from(source: AB)"],
 ["line.segment.start","A","line Probe = segment(start:A,end:C)"],
 ["line.segment.end","C","line Probe = segment(start:A,end:C)"],
 ["line.polar.start","A","line Probe = polar(start:A,angle:45,length:5)"],
 ["line.commonTangent.first","Circle1","line Probe = commonTangent(first: Circle1,second:Circle2,kind:@external,side:@left)"],
 ["line.commonTangent.second","Circle2","line Probe = commonTangent(first: Circle1,second:Circle2,kind:@external,side:@left)"],
 ["line.offset.sources","AB","line Probe = offset(sources:[AB],distance:1,side:@right,closed:false)"],
 ["line.join.paths","AB","line Probe = join(paths:[AB,BC])"],
 ["line.polyline.points","A","line Probe = polyline(points:[A,B,C])"],
 ["line.split.source","AB","line Probe = split(source:AB,at:Cut)"],
 ["line.split.at","Cut","line Probe = split(source:AB,at:Cut)"],
 ["line.mirrorCopy.axis1","A","line Probe = mirrorCopy(axis1:A,axis2:B,baseLines:[CD])"],
 ["line.mirrorCopy.axis2","B","line Probe = mirrorCopy(axis1:A,axis2:B,baseLines:[CD])"],
 ["line.mirrorCopy.baseLines","CD","line Probe = mirrorCopy(axis1:A,axis2:B,baseLines:[CD])"],
 ["path.from.source","Guide","path Probe = from(source:Guide)\npoint ReadAngles = coordinate(x: Probe#startAngleDeg,y: Probe#endAngleDeg)"],
 ["curve.bezier.start","A","curve Probe = bezier(start:A,end:C,startAngle:30,startLength:3,endAngle:90,endLength:2)"],
 ["curve.bezier.end","C","curve Probe = bezier(start:A,end:C,startAngle:30,startLength:3,endAngle:90,endLength:2)"],
 ["curve.bezier.intermediates","B","curve Probe = bezier(start:A,end:C,intermediates:[knot(angle:45,point:B,incoming:1,outgoing:2)])"],
 ["arc.arc.center","A","arc Probe = arc(center:A,radius:3,start:0,end:90)"],
 ["arc.through.point1","A","arc Probe = through(point1:A,point2:B,point3:C,start:0,end:90)"],
 ["arc.through.point2","B","arc Probe = through(point1:A,point2:B,point3:C,start:0,end:90)"],
 ["arc.through.point3","C","arc Probe = through(point1:A,point2:B,point3:C,start:0,end:90)"],
 ["arc.corner.end1","AB","arc Probe = corner(end1:AB#end,end2:BC#start,radius:2)"],
 ["arc.corner.end2","BC","arc Probe = corner(end1:AB#end,end2:BC#start,radius:2)"],
 ["text.label.anchor","A",'text Probe = label(text:"hello",anchor:A,size:3)'],
 ["image.image.origin","A",'image Probe = image(source:"fixture.png",origin:A,naturalWidthPx:10,naturalHeightPx:20,sourceDpi:300)'],
 ["mutation.move.from","A","move CD(from:A,to:B)"],
 ["mutation.move.to","B","move CD(from:A,to:B)"],
 ["mutation.extend.to","To","extend CD#end(to:To)"],
 ["mutation.mirrorMove.axis1","A","mirrorMove CD(axis1:A,axis2:B)"],
 ["mutation.mirrorMove.axis2","B","mirrorMove CD(axis1:A,axis2:B)"],
 ["extract.source","AB","extract E(source:AB,parts:[lower:start..Cut,upper:Cut..end])"],
 ["extract.boundary","Cut","extract E(source:AB,parts:[lower:start..Cut,upper:Cut..end])"],
 ["transformCopy.startPoint","A","transformCopy Copy(startPoint:A,endPoint:B,parts:[Part:CD])"],
 ["transformCopy.endPoint","B","transformCopy Copy(startPoint:A,endPoint:B,parts:[Part:CD])"],
 ["transformCopy.parts","CD","transformCopy Copy(startPoint:A,endPoint:B,parts:[Part:CD])"],
 ["measure.distance.point","A","const Read:number = distance(A,B)\npoint Probe = coordinate(x: Read,y:0)"],
 ["measure.length.path","AB","const Read:number = AB#length\npoint Probe = coordinate(x: Read,y:0)"],
 ["measure.angle.point","A","const Read:number = angle(A,B)\npoint Probe = coordinate(x: Read,y:0)"],
 ["module.argument","A","instance Probe = Child(anchor:A)"],
] as const;

export const drawableRequiredReaderRoles=new Set(["line.split.source","arc.corner.end1","arc.corner.end2"]);
export const supplementalReaderRoles=new Set([
 "point.tangentOffset.line:arc","mutation.move.from","mutation.move.to","mutation.extend.to",
 "mutation.mirrorMove.axis1","mutation.mirrorMove.axis2","extract.source","extract.boundary",
 "transformCopy.startPoint","transformCopy.endPoint","transformCopy.parts",
 "measure.distance.point","measure.length.path","measure.angle.point","module.argument"
]);
export const constReaderFixture=(producer:keyof typeof readerProducers,consumer:string,immutable:boolean,scope:"root"|"module")=>{
 const body=Object.entries(readerProducers).map(([key,value])=>value[immutable&&key===producer?1:0]).join("\n")+"\n"+consumer;
 const child=body.includes("Child(")?"module Child(anchor: point) {\n point Local = offset(from: anchor,dx:2,dy:3)\n}":"";
 return scope==="root"?"nui 1\n"+child+"\n"+body:"nui 1\n"+child+"\nmodule Shape(){\n"+body+"\n}\nexample {\n instance Instance = Shape()\n}";
};
