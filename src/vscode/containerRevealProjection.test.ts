import { describe, expect, it } from "vitest";
import {
  compileDslDocument, queryDslCanvasRevealSourceTarget, queryDslCanvasContainerDeclarationSourceTarget,
  queryDslCanvasSourceTarget, queryDslOutputPreviewRevealSourceTarget,
  containerMembershipDeclarationFor, selectContainerDeclarationTemplates, createContainerDeclarationTemplatesLookup
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElements } from "../geometry/evaluate";
import { resolveContainerMembershipFrames } from "../model/containerRevealMembership";
import { decodeContainerReveal, projectContainerReveal } from "./containerRevealProjection";

const source = [
  "nui 1",
  "namespace Outer {",
  "  line L = segment(start:(0,0),end:(10,0))",
  "  namespace Inner {",
  "    for j in range(min:0,max:1,step:1) {",
  "      line C = segment(start:(20+j*10,0),end:(20+j*10,10))",
  "    }",
  "  }",
  "}",
  "group Set = Outer::*",
  "group Empty = []",
  "",
  "line Other = from(source: Outer::L)"
].join("\n");
const fixture = () => {
  const compiled = compileDslDocument(source);
  if (!isLastGoodDslDocument(compiled)) throw Error(JSON.stringify(compiled.diagnostics));
  const snapshot = { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  const query = (position:number) => queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position});
  return {compiled,snapshot,query};
};

describe("#3302 Source authority and JSON container membership bridge", () => {
  it("admits only exact declaration name with existing semantic/Bake/Output precedence", () => {
    const { compiled, snapshot, query } = fixture();
    for (const [prefix, name, kind] of [["namespace ", "Outer", "namespace"], ["namespace ", "Inner","namespace"], ["group ","Set","geometrySet"], ["group ","Empty","geometrySet"]] as const) {
      const start = source.indexOf(prefix + name) + prefix.length;
      for (const caret of [start,start+1,start+name.length]) {
        const target = query(caret);
        expect(target).toMatchObject({status:"resolved",target:{kind:"container-declaration",containerKind:kind,name}});
        if (target.status !== "resolved" || target.target.kind !== "container-declaration") throw Error("No container authority");
        expect(queryDslCanvasContainerDeclarationSourceTarget(snapshot,compiled,caret)).toEqual(target.target);
        expect(queryDslCanvasSourceTarget({source:snapshot,compiled,position:caret})).toBeNull();
      }
      expect(query(start-prefix.length)).toEqual({status:"failed",reason:"no-target"});
    }
    expect(query(source.indexOf("\n\n") + 1)).toEqual({status:"failed",reason:"no-target"});
    expect(query(source.lastIndexOf("Outer::L") + 7)).toMatchObject({status:"resolved",target:{kind:"semantic"}});
    expect(queryDslOutputPreviewRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("group Set")+6}))
      .toMatchObject({status:"resolved",target:{kind:"geometrySet"}});
    expect(queryDslCanvasRevealSourceTarget({source:{...snapshot,sourceRevision:snapshot.sourceRevision+1},compiled,
      position:source.indexOf("group Set")+6})).toEqual({status:"failed",reason:"source-mismatch"});
  });

  it("preserves nested generated ranks through JSON and fails closed on missing or foreign proof", () => {
    const { compiled, query } = fixture();
    const target = query(source.indexOf("group Set")+6);
    if (target.status!=="resolved"||target.target.kind!=="container-declaration") throw Error("No Group source target");
    const projected = projectContainerReveal(compiled,target.target);
    if (!projected) throw Error("No container projection");
    const wire = JSON.parse(JSON.stringify(projected)) as typeof projected;
    expect(wire.templateRanks.length).toBeGreaterThan(wire.contexts[0]!.selection.members.length);
    // A local Reveal never crosses the JSON graph bridge. Without the
    // independent current publication, even a genuine projection is refused.
    expect(decodeContainerReveal(target.target,wire)).toBeNull();
    const restored = selectContainerDeclarationTemplates(compiled,containerMembershipDeclarationFor(target.target));
    if (restored.status!=="ready") throw Error("No local membership");
    const shared = createContainerDeclarationTemplatesLookup(compiled);
    const group = shared(containerMembershipDeclarationFor(target.target));
    const namespace = query(source.indexOf("namespace Outer")+10);
    if (namespace.status!=="resolved"||namespace.target.kind!=="container-declaration")throw Error("No namespace source target");
    const other = shared(containerMembershipDeclarationFor(namespace.target));
    if(group.status!=="ready"||other.status!=="ready")throw Error("No shared inventory");
    expect(group.contexts[0]!.selection.templateRanks).toBe(other.contexts[0]!.selection.templateRanks);
    const evaluated = evaluateElements(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
    const frames = resolveContainerMembershipFrames(restored,compiled.document.elements,evaluated);
    expect(frames.status).toBe("ready");
    if(frames.status!=="ready") throw Error(frames.reason);
    expect(frames.frames).toHaveLength(1);
    expect(frames.frames[0]!.members.map(member => {
      const geometry=evaluated.computedGeometry.get(member.elementId);
      return geometry?.kind==="line" ? geometry.start.x : null;
    })).toEqual([0,20,30]);
    expect(decodeContainerReveal(target.target,{...wire,templateRanks:[]})).toBeNull();
    expect(decodeContainerReveal(target.target,{...wire,declaration:{...wire.declaration,statementId:"foreign"}})).toBeNull();
    expect(decodeContainerReveal(target.target,{...wire,contexts:[...wire.contexts,...wire.contexts]})).toBeNull();
    const empty=query(source.indexOf("group Empty")+6);
    if(empty.status!=="resolved"||empty.target.kind!=="container-declaration")throw Error("No Empty target");
    expect(projectContainerReveal(compiled,empty.target)?.contexts.flatMap(context=>context.selection.members)).toEqual([]);
  });

  it("admits an uninstantiated Module declaration but never borrows a caller or invalid group", () => {
    const text = ["nui 1", "module Unused() {", "  namespace Body {",
      "    line Edge=segment(start:(0,0),end:(5,0))", "  }", "  group Inside=Body::*", "}",
      "namespace Outside {", "  point Other=coordinate(x:100,y:0)", "}"
    ].join("\n");
    const compiled=compileDslDocument(text);
    if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
    const snapshot={normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision};
    const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:text.indexOf("group Inside")+6});
    expect(query).toMatchObject({status:"resolved",target:{kind:"container-declaration",name:"Inside"}});
    if(query.status!=="resolved"||query.target.kind!=="container-declaration")throw Error("No authored declaration");
    expect(projectContainerReveal(compiled,query.target)?.contexts).toEqual([]);
    const invalid = "nui 1\ngroup Bad=Missing::*";
    const rejected=compileDslDocument(invalid);
    expect(queryDslCanvasContainerDeclarationSourceTarget(
      {normalizedSource:invalid,sourceRevision:rejected.spans.sourceMap.sourceRevision},rejected,invalid.indexOf("Bad")
    )).toBeNull();
  });
});

it("routes only generated Instance declaration names to concrete read-only membership, not ordinary Instance or output owners",()=>{
  const text=["nui 1","module Piece(X:number) {","line Edge=segment(start:(X,0),end:(X,10))","}",
    "instance Ordinary=Piece(X:10)","for i in range(min:0,max:1,step:1) {","instance Repeated=Piece(X:100+i*100)","}"].join("\n");
  const compiled=compileDslDocument(text);
  if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
  const snapshot={normalizedSource:text,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const ordinary=text.indexOf("instance Ordinary")+9,repeated=text.indexOf("instance Repeated")+9;
  expect(queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:ordinary})).toMatchObject({status:"resolved",target:{kind:"statement-owner"}});
  const target=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:repeated});
  expect(target).toMatchObject({status:"resolved",target:{kind:"container-declaration",containerKind:"moduleInstance",name:"Repeated"}});
  if(target.status!=="resolved"||target.target.kind!=="container-declaration")throw Error("Generated Instance not admitted");
  const evaluation=evaluateElements(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const membership=resolveContainerMembershipFrames(selectContainerDeclarationTemplates(compiled,containerMembershipDeclarationFor(target.target)),compiled.document.elements,evaluation);
  if(membership.status!=="ready")throw Error(membership.reason);
  expect(membership.frames.map(frame=>frame.members.map(member=>{
    const g=evaluation.computedGeometry.get(member.elementId);
    return g?.kind==="line"?g.start.x:null;
  }))).toEqual([[100],[200]]);
  expect(queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:repeated,statementOwnerEnvelope:"authored-code"}))
    .toMatchObject({status:"resolved",target:{kind:"statement-owner"}});
});
