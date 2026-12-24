import { describe,expect,it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { queryDslReferenceSpellingEdits } from "./dslReferenceSpellingQuery";
import { createDslSemanticOccurrenceIndex,dslSemanticIdentityKey,dslSemanticReferenceOccurrenceAt } from "./dslSemanticOccurrenceIndex";
import { authoredInventory } from "../../test-support/identifierAuthoredInventory";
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
  "construction.curve.bezier.start-end-startAngle-startLength-endAngle-endLength-intermediates":"BBBBBBBBBB",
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
  "generated.transformCopy":"BBBBBB",
  "control.if":"BBBB",
  "control.for":"BBBB",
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
  "builtin.pathDistance.0":"BBB",
  "builtin.tangentAngle.0":"BB",
  "builtin.lineDistance.0":"BB",
  "builtin.lineAngle.0":"BB",
};
// Gap owner #2985 (blocked by #2945), not a generic non-applicable fallback.
const unsupportedLeaves:Record<string,Readonly<Record<number,string>>> = {};
// Direction dispositions for registry roles that cannot be inferred from a
// fixture's admitted leaf status. Only explicitly named roles can opt out.
const registryNonPathRoles:Record<string,string>={
  "argument.transformation.edge.enabled":"retired enabled DSL",
  "argument.transformation.extend.enabled":"retired enabled DSL",
  "argument.transformation.move.enabled":"retired enabled DSL",
  "argument.transformation.mirrorMove.enabled":"retired enabled DSL",
  "argument.transformation.reverse.enabled":"retired enabled DSL",
  "argument.text.label.anchorPosition":"fixed schema choice, not a standalone reference path",
  "argument.for..variable":"local binder declaration, not a reference path",
  "common.enabled":"retired enabled DSL",
  "common.visible":"retired visible DSL",
  "common.id":"source identity metadata, not a reference path",
  "common.parent":"source owner metadata, not a reference path",
  "common.branch":"source branch metadata, not a reference path",
  "generated.extract.enabled":"retired enabled DSL",
  "generated.extract.visible":"retired visible DSL",
  "generated.transformCopy.enabled":"retired enabled DSL",
  "generated.transformCopy.visible":"retired visible DSL"
};
const registryExternalGaps:Record<string,number>={
  "argument.transformation.move.mirrorX":2949,
  "argument.mutation.move.mirrorX":2949
};
// Each mixed fixture explicitly assigns the relevant leaves. For example,
// condition itself is admitted; the if-body drawables are separate owners.
// Never declare an entire construction admitted or unsupported because
// one of its sibling operands happens to be.
const mixedRoleLeaves:Record<string,Readonly<Record<string,readonly number[]>>>={
  "construction.curve.bezier.start-end-startAngle-startLength-endAngle-endLength-intermediates":{
    "argument.curve.bezier.start":[0],"argument.curve.bezier.end":[1],
    "argument.curve.bezier.startAngle":[2],"argument.curve.bezier.startLength":[3],
    "argument.curve.bezier.endAngle":[4],"argument.curve.bezier.endLength":[5],
    "argument.curve.bezier.intermediates":[6,7,8,9]
  },
  "generated.transformCopy":{
    "generated.transformCopy.startPoint":[0],"generated.transformCopy.endPoint":[1],
    "generated.transformCopy.scale":[2],"generated.transformCopy.angleDeg":[3],
    "generated.transformCopy.mirrorX":[4],"generated.transformCopy.parts":[5],
    "statement.extract.member-source":[5]
  },
  "control.if":{"argument.if..condition":[0]},
  "control.for":{"argument.for..min":[0],"argument.for..max":[1],"argument.for..step":[2]},
  "builtin.pathDistance.0":{"builtin.pathDistance.0.0":[0],"builtin.pathDistance.0.1":[1],"builtin.pathDistance.0.2":[2]}
};
type DirectionDisposition={status:"proven"}|{status:"known-gap";issue:2985};
type DirectionEvidence={fixture:string;leaves:readonly number[];shorten:readonly DirectionDisposition[];expand:readonly DirectionDisposition[]};
const registryCoverage=()=>{
  const result=new Map<string,DirectionEvidence>();
  for(const fixture of fixtures){
    const direction=expected[fixture.id]!;
    const overrides=mixedRoleLeaves[fixture.id];
    if(direction.includes("N")&&!overrides)throw new Error(`Mixed direction fixture lacks leaf mapping: ${fixture.id}`);
    const roles=new Set([...fixture.roles,...Object.keys(overrides??{})]);
    for(const role of roles){
      if(!/^(argument|builtin|generated|common)\./.test(role)||role in registryNonPathRoles)continue;
      const leaves=overrides?.[role]??[...direction].map((_,i)=>i);
      if(overrides&&!overrides[role])throw new Error(`Missing mixed role mapping: ${role}`);
      if(!leaves.length||leaves.some(i=>!Number.isInteger(i)||i<0||i>=direction.length))throw new Error(`Invalid leaf mapping: ${role}`);
      if(result.has(role))throw new Error(`Duplicate registry role witness: ${role}`);
      const leafDispositions=()=>leaves.map((i):DirectionDisposition=>{
        if(direction[i]==="B")return {status:"proven"};
        if(direction[i]==="N"&&unsupportedLeaves[fixture.id]?.[i])return {status:"known-gap",issue:2985};
        throw new Error(`Missing direction evidence: ${fixture.id}:${i}`);
      });
      result.set(role,{fixture:fixture.id,leaves,shorten:leafDispositions(),expand:leafDispositions()});
    }
  }
  return result;
};
const registryKeys=()=>authoredInventory().filter(row=>/^(argument|builtin|generated|common)\./.test(row.id)).map(row=>row.id);
const checkRegistryCoverage=(roles:readonly string[],covered:ReadonlyMap<string,DirectionEvidence>)=>{
  const classified=[...covered.keys(),...Object.keys(registryNonPathRoles),...Object.keys(registryExternalGaps)];
  if(new Set(classified).size!==classified.length)throw new Error("Duplicate direction classification");
  if(JSON.stringify([...roles].sort())!==JSON.stringify(classified.sort()))throw new Error("Registry direction coverage drift");
  for(const row of covered.values()){
    if(row.shorten.length!==row.leaves.length||row.expand.length!==row.leaves.length)throw new Error("Missing direction evidence");
  }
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
  it("classifies every current construction and builtin registry role independently of returned edits",()=>{
    const coverage=registryCoverage();
    checkRegistryCoverage(registryKeys(),coverage);
    expect(()=>checkRegistryCoverage([...registryKeys(),"argument.point.coordinate.future"],coverage)).toThrow("Registry direction coverage drift");
    const missing=new Map(coverage);missing.delete("argument.point.coordinate.x");
    expect(()=>checkRegistryCoverage(registryKeys(),missing)).toThrow("Registry direction coverage drift");
    const missingDirection=new Map(coverage),sample=coverage.get("argument.point.coordinate.x")!;
    missingDirection.set("argument.point.coordinate.x",{...sample,expand:[]});
    expect(()=>checkRegistryCoverage(registryKeys(),missingDirection)).toThrow("Missing direction evidence");
    expect(coverage.get("builtin.pathDistance.0.0")?.shorten).toEqual([{status:"proven"}]);
    expect(coverage.get("builtin.pathDistance.0.1")?.expand).toEqual([{status:"proven"}]);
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

describe("construction references shared by generated parts and control bodies",()=>{
  it.each([
    ["transformCopy Result(startPoint: P,endPoint: Q,scale: N,angleDeg: N,mirrorX: Flag,parts:[One:Edge,Two:Cross])","scale: N","N"],
    ["transformCopy Result(startPoint: P,endPoint: Q,scale: N,angleDeg: N,mirrorX: Flag,parts:[One:Edge,Two:Cross])","mirrorX: Flag","Flag"],
    ["if (Flag) {\nfor v in range(min:1,max:2,step:1) {\npoint Result=offset(from: P,dx: N,dy:v)\n}\n}","from: P","P"],
    ["if (Flag) {\nfor v in range(min:1,max:2,step:1) {\npoint Result=offset(from: P,dx: N,dy:v)\n}\n}","dx: N","N"],
  ])("preserves a shared declaration in %s (%s)",(body,marker,name)=>{
    const raw=base+"\n"+body+"\n}";
    const from=raw.lastIndexOf(marker)+marker.length-name.length;
    const long="::Box::"+name;
    const original=compile(raw);
    const qualified=compile(raw.slice(0,from)+long+raw.slice(from+name.length));
    expect(queryDslReferenceSpellingEdits(original.source,original.compiled,from+1).expand)
      .toEqual({from,to:from+name.length,expectedText:name,newText:long});
    expect(queryDslReferenceSpellingEdits(qualified.source,qualified.compiled,from+7).shorten)
      .toEqual({from,to:from+long.length,expectedText:long,newText:name});
    const identity=(candidate:ReturnType<typeof compile>,caret:number)=>
      dslSemanticReferenceOccurrenceAt(candidate.compiled,createDslSemanticOccurrenceIndex(candidate.compiled),caret);
    const a=identity(original,from+1),b=identity(qualified,from+7);
    expect(a?.kind).toBe("reference");
    expect(b?.kind).toBe("reference");
    expect(dslSemanticIdentityKey(a!.identity)).toBe(dslSemanticIdentityKey(b!.identity));
  });
});
