import { planExtractModule } from "./extractModulePlanner";

import { planInlineModule } from "./inlineModulePlanner";
import { applyLineSplices } from "./textPatch";

import { describe, expect, it } from "vitest";
import {
  commitModelBridge, compileCanonicalText, compileFormalOutputFor,
  compileFreshCanonicalText, regenerateCanonicalFromModel
} from "./canonicalDocument";

const point = "nui 1\npoint P = coordinate(x:1,y:2)";

describe("canonical activity transition", () => {
  it.each(["enabled", "visible"])("rejects a generated %s gate before adoption", key => {
    const current = compileFreshCanonicalText(point, true, true);
    expect(current.doc.document.elements).toHaveLength(1);
    const model = {
      ...current.doc.document,
      elements: current.doc.document.elements.map(element => ({ ...element, [key]: false }))
    };
    expect(() => regenerateCanonicalFromModel(model, 1)).toThrow(key);
    expect(() => regenerateCanonicalFromModel(model, 1, true, true)).toThrow(key);
    expect(commitModelBridge(current, model).status).toBe("failed");
    expect(current.sourceText).toBe(point);
    expect(current.doc.document.elements[0]?.[key as "enabled" | "visible"]).not.toBe(false);
  });

  it("keeps ordinary model edits and rejects generated Layer settings", () => {
    const current = compileFreshCanonicalText(point, true, true);
    const model = current.doc.document;
    const changed = commitModelBridge(current, {
      ...model, elements: model.elements.map(element => ({ ...element, name: "visible" }))
    });
    expect(changed.status).toBe("committed");
    if (changed.status !== "committed") return;
    expect(changed.value.doc.namespaceTransition).toBe(true);
    expect(changed.value.sourceText).toContain("point visible");
    const hidden = { ...model, sourceDefaultLayerVisibilityLiteral: false };
    expect(() => regenerateCanonicalFromModel(hidden, 1, true, true)).toThrow("visible");
  });

  it("retains the mode after successful regeneration and fatal source recovery", () => {
    const current = compileFreshCanonicalText(point);
    const next = regenerateCanonicalFromModel(current.doc.document, 1, true, true);
    const dirty = compileCanonicalText(next, point.replace("y:2", "y:2,visible:false"));
    expect(dirty.status).toBe("fatal");
    expect(dirty.diagnostics.map(d => d.code)).toContain("retired-activity-element-visible");
    expect(dirty.doc).toBe(next.doc);
    const fixed = compileCanonicalText(dirty, "nui 1\nconst visible: boolean = true\npoint P = coordinate(x:2,y:3)");
    expect(fixed.doc.namespaceTransition).toBe(true);
    expect(fixed.docText).toBe(fixed.sourceText);
  });

  it("preserves transition mode through the formal example projection", () => {
    const source = point + "\nexample {\npoint Q = coordinate(x:3,y:4)\n}";
    const current = compileFreshCanonicalText(source, true, true);
    expect(current.docText).toBe(source);
    const formal = compileFormalOutputFor(current.doc);
    expect(formal).not.toBe(current.doc);
    expect(formal.namespaceTransition).toBe(true);
    expect(formal.document?.elements.map(e => e.name)).toEqual(["P"]);
  });
});

it("source refactor candidates retain the same parser gate and never synthesize a retired attribute",()=>{
  const source=["nui 1","namespace Separate {","point Other=coordinate(x:8,y:9)","}","module M() {",
    "point P=coordinate(x:1,y:2)","}","instance I=M()"].join("\n");
  const before=compileFreshCanonicalText(source,true,true).doc;
  expect(before.diagnostics).toEqual([]);
  const snapshot={source:{normalizedSource:source,sourceRevision:before.spans.sourceMap.sourceRevision},compiled:before};
  const id=(name:string)=>before.statementMap?.statementIdByStatementIndex?.get(before.statements.findIndex(statement=>statement.name===name));
  const result=planInlineModule({...snapshot,targets:[{documentKey:null,statementId:id("I")!}],policy:{includeHiddenInstances:false,includeDisabledInstances:false}});
  expect(result.status).toBe("planned");
  if(result.status==="planned"){
    const next=applyLineSplices(source,result.splices);
    expect(next).not.toMatch(/\b(?:enabled|visible)\s*:/);
    expect(compileFreshCanonicalText(next,true,true).status).toBe("valid");
  }
});

it("Extract validates generated source in the existing namespace interpretation",()=>{
  const source=["nui 1","namespace Separate {","point Other=coordinate(x:8,y:9)","}",
    "const width:number=10","const height:number=20","const inside:number=height+width","const after:number=inside*2"].join("\n");
  const before=compileFreshCanonicalText(source,true,true).doc;
  expect(before.diagnostics).toEqual([]);
  const snapshot={source:{normalizedSource:source,sourceRevision:before.spans.sourceMap.sourceRevision},compiled:before};
  const id=before.statementMap?.statementIdByStatementIndex?.get(before.statements.findIndex(statement=>statement.name==="inside"));
  const result=planExtractModule({...snapshot,statementIds:[id!],moduleName:"Extracted",instanceName:"Part"});
  expect(result.status).toBe("planned");
  if(result.status==="planned"){
    const next=applyLineSplices(source,result.splices);
    expect(next).not.toMatch(/\b(?:enabled|visible)\s*:/);
    expect(compileFreshCanonicalText(next,true,true).status).toBe("valid");
  }
});

it("inlines instance attributes as an independently resolved ordered geometry set",()=>{
  const source=["nui 1","layer Ink","style S {","width:3px,","}","style T {","color:#112233,","}",
    "module M() {","point P=coordinate(x:1,y:2)","}","instance I[S,T] in Ink = M()",
    "point Other=coordinate(x:8,y:9)"].join("\n");
  const before=compileFreshCanonicalText(source).doc;
  expect(before.diagnostics).toEqual([]);
  const snapshot={source:{normalizedSource:source,sourceRevision:before.spans.sourceMap.sourceRevision},compiled:before};
  const id=before.statementMap?.statementIdByStatementIndex?.get(before.statements.findIndex(statement=>statement.name==="I"));
  const result=planInlineModule({...snapshot,targets:[{documentKey:null,statementId:id!}],policy:{includeHiddenInstances:false,includeDisabledInstances:false}});
  expect(result.status,result.status==="rejected"?result.message:undefined).toBe("planned");
  if(result.status!=="planned")return;
  const next=applyLineSplices(source,result.splices);
  expect(next).toContain("namespace I {");
  expect(next).toContain("group I_geometry = I::*");
  expect(next).toContain("apply I_geometry(style: S)");
  expect(next).toContain("apply I_geometry(style: T)");
  expect(next).toContain("apply I_geometry(layer: Ink)");
  const after=compileFreshCanonicalText(next);
  expect(after.status).toBe("valid");
  const point=after.doc.document.elements.find(e=>e.name==="P")!;
  expect(point.effectiveApplyLayer?.layerName).toBe("Ink");
  expect(point.orderedStyleContributions).toHaveLength(2);
  expect(after.doc.document.elements.find(e=>e.name==="Other")?.effectiveApplyLayer).toBeUndefined();
});
