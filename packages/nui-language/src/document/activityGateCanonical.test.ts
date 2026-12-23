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
    expect(regenerateCanonicalFromModel(model, 1).sourceText).toContain(key + ": false");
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
