import {afterAll,expect,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,queryDslSourceValueStepIntent,queryDslDrawableNumericEvaluationResult,
 queryDslDrawableNumericLiteralEvaluationResult,queryDslOrdinaryConstructionOperandEvaluationResult,queryDslTransformationNumericEvaluationResult,
 queryDslMaterializedGeometryOperandEvaluationResult} from "@nuinuicad/nui-language";
import { valueOperationArgumentLedger,rootValueRoleExpectations as expected } from "../../packages/nui-language/test-support/valueOperationArgumentLedger";

// Independent canonical root examples; field expectations recorded from
// exact pre-migration acceptance, not generated from the command under test.
const fixtures=[
 ["point.coordinate","point Probe = coordinate(x: 12, y: 13)"],
 ["point.from","point Probe = from(source: Immutable)"],
 ["point.offset","point Probe = offset(from: A, dx: 2, dy: 3)"],
 ["point.polar","point Probe = polar(from: A, angle: 30, distance: 5)"],
 ["point.between","point Probe = between(start: A, end: B, ratio: 0.5)"],
 ["point.between","point Probe = between(start: A, end: B, distance: 3)"],
 ["point.onLine","point Probe = onLine(from: AB#start, distance: 3)"],
 ["point.onLine","point Probe = onLine(from: AB#start, ratio: 0.5)"],
 ["point.intersection","point Probe = intersection(line1: AB, line2: CD, index: 0, extensions: true)"],
 ["point.tangentOffset","point Probe = tangentOffset(line: AB, base: A, angle: 30, distance: 3)"],
 ["point.tangentOffset","point Probe = tangentOffset(line: Circle1, base: B, curveSide: @convex, distance: 3)"],
 ["point.bezierExtremePoint","point Probe = bezierExtremePoint(source: Guide, segmentIndex: 0, direction: 90)"],
 ["point.bezierBulgePoint","point Probe = bezierBulgePoint(source: Guide, segmentIndex: 0)"],
 ["line.segment","line Probe = segment(start: A, end: B)"],
 ["line.from","line Probe = from(source: AB)"],
 ["line.polar","line Probe = polar(start: A, angle: 45, length: 5)"],
 ["line.commonTangent","line Probe = commonTangent(first: Circle1, second: Circle2, kind: @external, side: @left)"],
 ["line.offset","line Probe = offset(sources: [AB], distance: 1, side: @right, closed: false, suppressTrimWarnings: true)"],
 ["line.join","line Probe = join(paths: [AB, BC], closed: false)"],
 ["line.polyline","line Probe = polyline(points: [A, B, C], closed: false)"],
 ["line.split","line Probe = split(source: AB, at: A)"],
 ["line.mirrorCopy","line Probe = mirrorCopy(axis1: A, axis2: B, baseLines: [CD])"],
 ["path.from","path Probe = from(source: Guide)"],
 ["curve.bezier","curve Probe = bezier(start: A, end: C, startAngle: 30, startLength: 3, endAngle: 90, endLength: 2, intermediates: [knot(angle: 45, point: B, incoming: 1, outgoing: 2)])"],
 ["arc.arc","arc Probe = arc(center: A, radius: 3, start: 0, end: 90, direction: @counterclockwise)"],
 ["arc.through","arc Probe = through(point1: A, point2: B, point3: C, start: 0, end: 90)"],
 ["arc.corner","arc Probe = corner(end1: AB#start, end2: CD#start, radius: 2, index: 0)"],
 ["text.label","text Probe = label(text: \"hello\", anchor: A, size: 3, angleDeg: 30, anchorPosition: @topLeft)"],
 ["image.image","image Probe = image(source: \"fixture.png\", origin: A, naturalWidthPx: 10, naturalHeightPx: 20, sourceDpi: 300, targetPixelsPerMm: 10, scale: 2, angleDeg: 30, mirrorX: true)"],
 ["if.","if (3 > 1) {\n point Probe = coordinate(x: 1, y: 2)\n}"],
 ["for.","for i in range(min: 0, max: 1, step: 1) {\n point Probe = coordinate(x: i,y: 2)\n}"]
] as const;
const basePrefix=["nui 1","point A = coordinate(x: 0, y: 0)","point B = coordinate(x: 10, y: 0)","point C = coordinate(x: 10, y: 10)","point D = coordinate(x: 0,y: 10)","line AB = segment(start: A, end: B)","line BC = segment(start: B, end: C)","line CD = segment(start: C, end: D)","curve Guide = bezier(start: A, end: B, startAngle: 90,startLength:5,endAngle:90,endLength:5)","arc Circle1 = arc(center: A,radius:2,start:0,end:360)","arc Circle2 = arc(center: B,radius:2,start:0,end:360)"].join("\n")+"\n";
const seen=new Set<string>(),displayReceipts=new Set<string>(),stepReceipts=new Set<string>();
it.each(fixtures)("#2949 current root value roles %s %s",(role,fixture)=>{
 const prefix=basePrefix+(role==="point.from"?"const Immutable: point = coordinate(x: 3, y: 4)\n":"");
 const source={normalizedSource:prefix+fixture,sourceRevision:1};
 const parsed=parseDslSnapshot(source,true,true);
 const compiled=compileDslDocument(source.normalizedSource,{preparsed:parsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
   assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,"behavior:"+index]))});
 expect(compiled.diagnostics).toEqual([]);
 const statement=compiled.statements.find(row=>row.documentRange.from>=prefix.length);
 expect(statement).toBeDefined();
 const logical=compiled.spans.logicalStatementByRangeFrom.get(statement!.documentRange.from)!;
 const fields=new Map(expected[role]!.split(" ").map(row=>{
   const [arg,expectation]=row.split("=");return [arg!,expectation!];
 }));
 for(const attr of statement!.attrs){
   const value=logical.logicalText.slice(attr.valueStart,attr.valueEnd);
   const position=prefix.length+attr.valueStart+(value.startsWith("@")?1:0);
   const selection={start:position,end:position},caret={line:prefix.split("\n").length-1,character:position-prefix.length};
   const result=queryDslSourceValueStepIntent({source,semantic:{sourceRevision:1,compiled},selections:[selection],direction:1});
   const display=queryDslDrawableNumericEvaluationResult(compiled,caret)||queryDslDrawableNumericLiteralEvaluationResult(compiled,caret)||
     queryDslOrdinaryConstructionOperandEvaluationResult(compiled,caret)||queryDslMaterializedGeometryOperandEvaluationResult(compiled,caret);
   expect(fields.has(attr.key),role+"/"+attr.key).toBe(true);
   const [step,shown]=fields.get(attr.key)!.split("/");
   expect(result.kind,role+"/"+attr.key).toBe(step);
   if(result.kind==="native")expect(result.range).toEqual({from:prefix.length+attr.valueStart,to:role==="if."?prefix.length+attr.valueStart+1:prefix.length+attr.valueEnd});
   if(result.kind==="edit"){
     expect(result.plan.edit.expectedText).toBe(value);
     expect(result.plan.edit.from).toBe(prefix.length+attr.valueStart);
     expect(result.plan.edit.to).toBe(prefix.length+attr.valueEnd);
     expect(result.plan.edit.newText).not.toBe(value);
   }
   expect(Boolean(display),role+"/"+attr.key).toBe(shown==="display");
   if(display&&"selector" in display&&"parameterKey" in display.selector){
     const row=valueOperationArgumentLedger.find(candidate=>candidate.id===role+"/"+attr.key);
     expect(display.selector.parameterKey).toBe(row?.parameterKey);
   }
   const id=role+"/"+attr.key;
   seen.add(id);
   if(result.kind==="native"||result.kind==="edit")stepReceipts.add(id);
   if(display)displayReceipts.add(id);
 }
});
afterAll(()=>{
 for(const operation of ["display","step"] as const){
   const receipt=operation==="display"?displayReceipts:stepReceipts;
   expect([...receipt].sort()).toEqual(valueOperationArgumentLedger.filter(row=>row.operations[operation].evidence==="root-argument-"+operation).map(row=>row.id).sort());
 }
 for(const [role,fields] of Object.entries(expected))for(const field of fields.split(" ")){
   expect(seen.has(role+"/"+field.split("=")[0]),role+"/"+field).toBe(true);
 }
});

const compoundFixtures=[
 ["point.offset","point Probe = offset(from: (101, 102), dx: 2, dy: 3)",["from.x","from.y"]],
 ["point.polar","point Probe = polar(from: (101, 102), angle: 30, distance: 5)",["from.x","from.y"]],
 ["point.between","point Probe = between(start: (101, 102), end: (103, 104), ratio: 0.5)",["start.x","start.y","end.x","end.y"]],
 ["line.segment","line Probe = segment(start: (101, 102), end: (103, 104))",["start.x","start.y","end.x","end.y"]],
 ["line.polar","line Probe = polar(start: (101, 102), angle: 45, length: 5)",["start.x","start.y"]],
 ["line.polyline","line Probe = polyline(points: [(101, 102), B, (103, 104)], closed: false)",["points:{index}:x","points:{index}:y","points:{index}:x","points:{index}:y"]],
 ["line.mirrorCopy","line Probe = mirrorCopy(axis1: (101, 102), axis2: (103, 104), baseLines: [AB])",["axis1.x","axis1.y","axis2.x","axis2.y"]],
 ["curve.bezier","curve Probe = bezier(start: (101, 102), end: (103, 104), intermediates: [knot(point: (105, 106), angle: 107, incoming: 108, outgoing: 109)])",["start.x","start.y","end.x","end.y","intermediate:{knot}:point:x","intermediate:{knot}:point:y","intermediate:{knot}:handleAngleDeg","intermediate:{knot}:incomingHandleLength","intermediate:{knot}:outgoingHandleLength"]],
 ["arc.arc","arc Probe = arc(center: (101, 102), radius: 3, start: 0, end: 90)",["center.x","center.y"]],
 ["arc.through","arc Probe = through(point1: (101, 102), point2: (103, 104), point3: (105, 106), start: 0, end: 90)",["point1.x","point1.y","point2.x","point2.y","point3.x","point3.y"]],
 ["text.label",'text Probe = label(text: "hello", anchor: (101, 102), size: 3)',["anchor.x","anchor.y"]],
 ["image.image",'image Probe = image(source: "fixture.png", origin: (101, 102), naturalWidthPx: 10, naturalHeightPx: 20, sourceDpi: 72, targetPixelsPerMm: 10, scale: 1)',["origin.x","origin.y"]]
] as const;
const compoundReceipts=new Set<string>();
it.each(compoundFixtures)("#2949 retains exact compound Step Value token %s", (role, fixture, fields)=>{
 const text=basePrefix+fixture;
 const source={normalizedSource:text,sourceRevision:1};
 const parsed=parseDslSnapshot(source,true,true);
 const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
   assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"compound:"+i]))});
 expect(compiled.diagnostics).toEqual([]);
 for(const [index,field] of fields.entries()){
   const raw=String(101+index),from=text.indexOf(raw,basePrefix.length);
   expect(from).toBeGreaterThan(basePrefix.length);
   const result=queryDslSourceValueStepIntent({source,semantic:{sourceRevision:1,compiled},selections:[{start:from,end:from+raw.length}],direction:1});
   const handle=field.startsWith("intermediate:")&&!field.includes(":point:");
   if(handle){expect(result,role+"/"+field).toEqual({kind:"none"});continue;}
   expect(result,role+"/"+field).toEqual({kind:"native",sourceRevision:1,range:{from,to:from+raw.length}});
   compoundReceipts.add(role+"/"+field);
 }
});
afterAll(()=>{
 expect([...compoundReceipts].sort()).toEqual(valueOperationArgumentLedger.filter(row=>row.operations.step.evidence==="compound-argument-step").map(row=>row.id).sort());
});

const recipes=[
 ["mutation.move","move AB(from: (fromX, fromY), to: (toX, toY), scale: scaleValue, angleDeg: angleValue)",[["from.x","fromX","startPoint:x"],["from.y","fromY","startPoint:y"],["to.x","toX","endPoint:x"],["to.y","toY","endPoint:y"],["scale","scaleValue","scale"],["angleDeg","angleValue","angleDeg"]]],
 ["mutation.extend","extend AB#end(to: (toX, toY))",[["to.x","toX","point:x"],["to.y","toY","point:y"]]],
 ["mutation.mirrorMove","mirrorMove AB(axis1: (fromX, fromY), axis2: (toX, toY))",[["axis1.x","fromX","axisPoint1:x"],["axis1.y","fromY","axisPoint1:y"],["axis2.x","toX","axisPoint2:x"],["axis2.y","toY","axisPoint2:y"]]],
 ["mutation.edge","edge [AB#end, BC#start](index: idx)",[["index","idx","intersectionIndex"]]]
] as const;
const recipeReceipts=new Set<string>();
it.each(recipes)("#2949 displays exact typed transformation operand %s",(role,fixture,fields)=>{
 const prefix=basePrefix+["const fromX: number = 0","const fromY: number = 0","const toX: number = 2","const toY: number = 3","const scaleValue: number = 2","const angleValue: number = 30","const idx: number = 0"].join("\n")+"\n";
 const source={normalizedSource:prefix+fixture,sourceRevision:1};
 const parsed=parseDslSnapshot(source,true,true);
 const compiled=compileDslDocument(source.normalizedSource,{preparsed:parsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,namespaceTransition:true,
   assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"recipe:"+i]))});
 expect(compiled.diagnostics).toEqual([]);
 for(const [field,token,key] of fields){
   const character=fixture.indexOf(token,fixture.indexOf("(")),from=prefix.length+character;
   expect(character).toBeGreaterThan(0);
   const display=queryDslTransformationNumericEvaluationResult(compiled,{line:prefix.split("\n").length-1,character});
   expect(display,role+"/"+field).toMatchObject({token:{from,to:from+token.length},expression:token,selector:{parameterKey:key}});
   const row=valueOperationArgumentLedger.find(row=>row.id===role+"/"+field);
   expect(row?.parameterKey).toBe(key);
   recipeReceipts.add(role+"/"+field);
 }
});
afterAll(()=>{
 expect([...recipeReceipts].sort()).toEqual(valueOperationArgumentLedger.filter(row=>row.operations.display.evidence==="transformation-argument-display").map(row=>row.id).sort());
});
