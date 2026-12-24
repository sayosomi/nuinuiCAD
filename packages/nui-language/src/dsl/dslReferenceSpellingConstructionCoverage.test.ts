import { describe,expect,it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { queryDslReferenceSpellingEdits } from "./dslReferenceSpellingQuery";
import { createDslSemanticOccurrenceIndex,dslSemanticIdentityKey,dslSemanticReferenceOccurrenceAt } from "./dslSemanticOccurrenceIndex";
import { identifierConstructionBase,identifierConstructionProofs,identifierBuiltinProofs } from "../../test-support/identifierConstructionProofs";

// Each fixture supplies authored inputs independent of any occurrence index.
// B denotes an admitted bidirectional reference leaf; N denotes a current
// non-admitted leaf requiring an individually identified limitation.
const expected:Record<string,string>={
  "construction.point.coordinate.x-y":"BB",
  "construction.point.from.source":"B",
  "construction.point.offset.from-dx-dy":"BBB",
  "construction.point.polar.from-angle-distance":"BBB",
  "construction.point.between.start-end-distance":"BBB",
  "construction.point.between.ratio":"BBB",
  "construction.point.onLine.from-distance":"BB",
  "construction.point.onLine.ratio":"BB",
  "construction.point.intersection.line1-line2-index-extensions":"BBBB",
  "construction.point.tangentOffset.line-base-angle-distance":"BBBB",
  "construction.point.tangentOffset.curveSide":"BBBB",
  "construction.point.bezierExtremePoint.source-segmentIndex-direction":"BBB",
  "construction.point.bezierBulgePoint.source-segmentIndex":"BB",
  "construction.line.segment.start-end":"BB",
  "construction.line.from.source":"B",
  "construction.line.polar.start-angle-length":"BBB",
  "construction.line.commonTangent.first-second-kind-side":"BBBB",
  "construction.line.offset.sources-distance-side-closed-suppressTrimWarnings":"BBBBBB",
  "construction.line.join.paths-closed":"BBB",
  "construction.line.polyline.points-closed":"BBBB",
  "construction.line.split.source-at":"BB",
  "construction.line.mirrorCopy.axis1-axis2-baseLines":"BBBB",
  "construction.path.from.source":"B",
  "construction.curve.bezier.start-end-startAngle-startLength-endAngle-endLength-intermediates":"BBBBBBBNNN",
  "construction.arc.arc.center-radius-start-end-direction":"BBBBB",
  "construction.arc.through.point1-point2-point3-start-end":"BBBBB",
  "construction.arc.corner.end1-end2-radius-index":"BBBB",
  "construction.text.label.text-anchor-size-angleDeg":"BBBB",
  "construction.image.image.source-origin-naturalWidthPx-naturalHeightPx-sourceDpi-targetPixelsPerMm-scale-angleDeg-mirrorX":"BBBBBBBBB",
  "mutation.edge":"BBB",
  "mutation.extend":"BB",
  "construction.transformation.move.from-to-scale-angleDeg":"BBBBBB",
  "construction.transformation.mirrorMove.axis1-axis2":"BBBB",
  "mutation.reverse":"B",
  "generated.extract":"BBB",
  "generated.transformCopy":"BBNNNB",
  "control.if":"BNNN",
  "control.for":"BBBN",
  "builtin.abs.0":"B",
  "builtin.min.0":"BB",
  "builtin.max.0":"BB",
  "builtin.sqrt.0":"B",
  "builtin.round.0":"B",
  "builtin.round.1":"BB",
  "builtin.floor.0":"B",
  "builtin.floor.1":"BB",
  "builtin.ceil.0":"B",
  "builtin.ceil.1":"BB",
  "builtin.roundTo.0":"BB",
  "builtin.isClose.0":"BBB",
  "builtin.sin.0":"B",
  "builtin.cos.0":"B",
  "builtin.tan.0":"B",
  "builtin.asin.0":"B",
  "builtin.acos.0":"B",
  "builtin.atan.0":"B",
  "builtin.atan2.0":"BB",
  "builtin.spreadAngle.0":"BB",
  "builtin.string.0":"B",
  "builtin.nameOf.0":"B",
  "builtin.sourceName.0":"B",
  "builtin.distance.0":"BB",
  "builtin.angle.0":"BB",
  "builtin.pathDistance.0":"NBB",
  "builtin.tangentAngle.0":"BB",
  "builtin.lineDistance.0":"BB",
  "builtin.lineAngle.0":"BB",
};
// Gap owner #2985 (blocked by #2945), not a generic non-applicable fallback.
const unsupportedLeaves:Record<string,Readonly<Record<number,string>>> = {
  "construction.curve.bezier.start-end-startAngle-startLength-endAngle-endLength-intermediates":{
    7:"drawable knot angle",8:"drawable knot incoming handle length",9:"drawable knot outgoing handle length"
  },
  "generated.transformCopy":{2:"generated recipe scale",3:"generated recipe angleDeg",4:"generated recipe mirrorX"},
  "control.if":{1:"controlled drawable from",2:"controlled drawable dx",3:"controlled drawable dy"},
  "control.for":{3:"controlled drawable coordinate y"},
  "builtin.pathDistance.0":{0:"segment accepted as path operand"}
};
const base=identifierConstructionBase.replace("nui 1","nui 1\nnamespace Box {");
const names=/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle)\b/g;
const compile=(normalizedSource:string)=>{
  const source={normalizedSource,sourceRevision:17},parsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(normalizedSource,{sourceRevision:17,preparsed:parsed,
    assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"spelling:"+i])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  return {source,compiled};
};
const fixtures=[...identifierConstructionProofs,...identifierBuiltinProofs];
describe("current construction and builtin reference spelling witness matrix",()=>{
  it("detects every new and removed fixture before inheriting a direction claim",()=>{
    expect(Object.keys(expected).sort()).toEqual(fixtures.map(p=>p.id).sort());
  });
  it("requires an explicit issue and independently classified witness for each missing direction",()=>{
    const observed = Object.entries(expected).flatMap(([id,roles])=>[...roles].flatMap((role,ordinal)=>role==="N"?[`${id}:${ordinal}`]:[]));
    const known = Object.entries(unsupportedLeaves).flatMap(([id,roles])=>Object.entries(roles).map(([ordinal,reason])=>{
      expect(reason.length).toBeGreaterThan(0);
      return `${id}:${ordinal}`;
    }));
    expect(known.sort()).toEqual(observed.sort());
  });
  for(const p of fixtures)it(p.id,()=>{
    // Keep the legal whitespace before an absolute path; compact-colon
    // refusal is independently tested in the common candidate policy.
    const body=p.source.replace(/:(?=[A-Z])/g,": ");
    const references=[...body.matchAll(names)];
    const direction=expected[p.id];
    expect(direction?.length).toBe(references.length);
    const original=compile(base+"\n"+body+"\n}");
    const originalIndex=createDslSemanticOccurrenceIndex(original.compiled);
    references.forEach((m,i)=>{
      const from=base.length+1+m.index!,to=from+m[0].length;
      const long="::Box::"+m[0];
      const qualifiedText=original.source.normalizedSource.slice(0,from)+long+original.source.normalizedSource.slice(to);
      const qualified=compile(qualifiedText);
      const expand=queryDslReferenceSpellingEdits(original.source,original.compiled,from+1).expand;
      const shorten=queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+7).shorten;
      if(direction![i]==="B"){
        expect(expand).toEqual({from,to,expectedText:m[0],newText:long});
        expect(shorten).toEqual({from,to:from+long.length,expectedText:long,newText:m[0]});
        // The #2943 canonical occurrence authority must agree after the
        // independent literal edit, including the terminal of a qualified path.
        const originalOccurrence=dslSemanticReferenceOccurrenceAt(original.compiled,originalIndex,from+1);
        const qualifiedOccurrence=dslSemanticReferenceOccurrenceAt(qualified.compiled,createDslSemanticOccurrenceIndex(qualified.compiled),from+7);
        expect(originalOccurrence?.kind).toBe("reference");
        expect(qualifiedOccurrence?.kind).toBe("reference");
        expect(dslSemanticIdentityKey(qualifiedOccurrence!.identity)).toBe(dslSemanticIdentityKey(originalOccurrence!.identity));
      }else{
        expect(expand).toBeUndefined();expect(shorten).toBeUndefined();
      }
    });
  });
});
