import {describe,expect,it} from "vitest";
import {
  canvasOverlapCandidateAt, canvasOverlapOptionDomId, canvasOverlapRowIdentity, canvasOverlapRowsAreUnambiguous,
  sameOrderedCanvasOverlapCandidates
} from "./canvasOverlapIdentity";
import type { CanvasIdentityCandidate, BezierHandleOverlay } from "./DrawingCanvasTypes";

const at={x:4,y:6};
const point=(elementId:string,ownerPath:string):CanvasIdentityCandidate=>({elementId,name:"same",kind:"point",ownerPath,representativeScreen:at});
const handle=(role:BezierHandleOverlay["role"],id:string,intermediatePointId?:string):CanvasIdentityCandidate=>({
  elementId:"curve",name:"same",kind:"bezierCurve",representativeScreen:at,
  bezierHandle:{id,curveId:"curve",role,intermediatePointId,anchor:at,control:at}
});

describe("#2951 exact overlap option identity",()=>{
  it("binds a row to its runtime owner and precise handle role, not its label, path or index",()=>{
    const a=point("left.point","Left"),b=point("right.point","Right");
    const incoming=handle("intermediateIncoming","curve:k:incoming","k");
    const outgoing=handle("intermediateOutgoing","curve:k:outgoing","k");
    const candidates=[a,b,incoming,outgoing];
    expect(canvasOverlapRowsAreUnambiguous(candidates)).toBe(true);
    expect(canvasOverlapOptionDomId(canvasOverlapRowIdentity(outgoing))).toBe("canvas-overlap-candidate-curve:k:outgoing");
    expect(canvasOverlapCandidateAt(candidates,1,canvasOverlapRowIdentity(b))).toBe(b);
    expect(canvasOverlapCandidateAt([b,a,incoming,outgoing],1,canvasOverlapRowIdentity(b))).toBeNull();
    expect(canvasOverlapCandidateAt(candidates,2,canvasOverlapRowIdentity(outgoing))).toBeNull();
    const changedRole={...incoming,bezierHandle:{...incoming.bezierHandle!,role:"intermediateOutgoing" as const}};
    expect(canvasOverlapCandidateAt([a,b,changedRole,outgoing],2,canvasOverlapRowIdentity(incoming))).toBeNull();
    expect(sameOrderedCanvasOverlapCandidates(candidates,[{...a,name:"renamed",ownerPath:"Other",representativeScreen:{x:9,y:5}},b,incoming,outgoing])).toBe(true);
    expect(sameOrderedCanvasOverlapCandidates(candidates,[b,a,incoming,outgoing])).toBe(false);
    expect(sameOrderedCanvasOverlapCandidates(candidates,[a,b,changedRole,outgoing])).toBe(false);
    expect(canvasOverlapCandidateAt(candidates,-1,canvasOverlapRowIdentity(a))).toBeNull();
  });
  it("rejects conflicting row IDs and handle owners instead of presenting an ambiguous menu",()=>{
    const a=point("curve:k:incoming","Left"),incoming=handle("intermediateIncoming","curve:k:incoming","k");
    expect(canvasOverlapRowsAreUnambiguous([a,incoming])).toBe(false);
    expect(canvasOverlapRowsAreUnambiguous([a,a])).toBe(false);
    expect(canvasOverlapRowsAreUnambiguous([{...incoming,elementId:"differentOwner"}])).toBe(false);
    expect(canvasOverlapRowsAreUnambiguous([handle("intermediateIncoming","curve:missing:incoming")])).toBe(false);
    expect(canvasOverlapRowsAreUnambiguous([handle("start","curve:start","wrong-slot")])).toBe(false);
    expect(canvasOverlapRowsAreUnambiguous([{...a,elementId:""}])).toBe(false);
  });
});
