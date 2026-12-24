import { describe, expect, it } from "vitest";
import { planDslRenameEditsResult } from "@nuinuicad/nui-language";
import { compileDslDocument, type CompiledDslDocument, type DslDocumentData } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";
import { dslFlatTextForElements, dslTextForElements } from "@nuinuicad/nui-language";
import { getDirectParentIds } from "@nuinuicad/nui-language";
import type { RenameAnalysis } from "@nuinuicad/nui-language/document";
import { analyzeRename } from "@nuinuicad/nui-language/document";
import { reconcileStatements } from "@nuinuicad/nui-language/document";
import { applyLineSplices, buildTextPatch } from "@nuinuicad/nui-language/document";

const complete = (source: string) => {
  const compiled = compileDslDocument(source);
  expect(compiled.document).not.toBeNull();
  expect(compiled.statementMap).not.toBeNull();
  return compiled as CompiledDslDocument & {
    document: DslDocumentData;
    statementMap: NonNullable<CompiledDslDocument["statementMap"]>;
  };
};

const renameDocument = (document: DslDocumentData, id: string, name: string): DslDocumentData => ({
  ...document,
  elements: document.elements.map((element) => element.id === id ? { ...element, name } : element)
});

const recompileWithInheritedIds = (before: ReturnType<typeof complete>, source: string) => {
  const parsed = parseDsl(source);
  const reconciled = reconcileStatements({
    oldStatements: before.statements,
    oldLines: before.sourceLines,
    oldElementIds: before.statementMap.elementIdByStatementIndex,
    oldStatementIds: before.statementMap.statementIdByStatementIndex,
    newStatements: parsed.statements,
    newLines: source.split("\n")
  }, { createId: () => "unexpected-new-id" });
  const after = compileDslDocument(source, { preparsed: parsed, assignedElementIds: reconciled.assignedIds,assignedStatementIds:reconciled.assignedIds });
  expect(after.document).not.toBeNull();
  expect(after.statementMap).not.toBeNull();
  return after as ReturnType<typeof complete>;
};

const renamedText = (source: string, compiled: ReturnType<typeof complete>, targetId: string, newName: string) =>
  applyLineSplices(source, buildTextPatch({
    old: compiled,
    newDocument: renameDocument(compiled.document, targetId, newName)
  }));

const rejectedDetailLabel = (analysis: Extract<RenameAnalysis, { verdict: "rejected" }>): string => {
  switch (analysis.reason) {
    case "invalid-source":
      return analysis.detail.message;
    case "target-not-found":
      return analysis.detail.targetElementId;
    case "invalid-name":
      return `${analysis.detail.input}:${analysis.detail.message}`;
    case "same-scope-conflict":
      return `${analysis.detail.conflictingElementId}:${analysis.detail.conflictingLine}`;
    case "analysis-incomplete":
      return analysis.detail.message;
    case "resolution-change":
      return String(analysis.detail.changes[0]?.line ?? 0);
    default: {
      const exhaustive: never = analysis;
      return exhaustive;
    }
  }
};



describe("renameAnalysis contract", () => {
  it("includes an unnamed target statement even when no reference text changes", () => {
    const source = dslTextForElements([
      { id: "p", name: "", type: "freePoint", activity: "visible", x: 0, y: 0 }
    ]);
    const compiled = complete(source);
    const analysis = analyzeRename({
      sourceText: source,
      compiled,
      targetElementId: compiled.document.elements[0].id,
      newName: "Named"
    });

    // The unnamed point's construction call spans every physical line after
    // "nui 1" (a canonical vertical call), and
    // expectedPatchedLines now covers a changed statement's full line range
    // (renameAnalysisCandidate.ts) rather than just a diffed line.
    const statementLineCount = source.split("\n").length - 1;
    expect(analysis).toMatchObject({
      verdict: "ok",
      expectedPatchedLines: Array.from({ length: statementLineCount }, (_, index) => index + 2),
      occurrences: []
    });
  });

  it("preserves an explicit id and its reference resolution", () => {
    const source = dslFlatTextForElements([
      { id: "persisted-a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      {
        id: "user-1",
        name: "User",
        type: "offsetPoint",
        activity: "visible",
        fromPoint: { mode: "reference", pointId: "persisted-a" },
        dx: 1,
        dy: 0
      }
    ]);
    const compiled = complete(source);
    const target = compiled.document.elements.find((element) => element.id === "persisted-a")!;
    const analysis = analyzeRename({ sourceText: source, compiled, targetElementId: target.id, newName: "B" });

    expect(analysis.verdict).toBe("ok");
    if (analysis.verdict !== "ok") return;
    const after = recompileWithInheritedIds(compiled, renamedText(source, compiled, target.id, analysis.newName));
    const renamed = after.document.elements.find((element) => element.name === "B")!;
    const user = after.document.elements.find((element) => element.name === "User")!;
    expect(renamed.id).toBe("persisted-a");
    expect(getDirectParentIds(user)).toContain("persisted-a");
  });

  it("tracks a qualified reference in another scope", () => {
    const source=["nui 1","point P=coordinate(x:0,y:0)","namespace G {","point P=coordinate(x:1,y:0)","}",
      "point User=offset(from: G::P,dx:1,dy:0)"].join("\n");
    const compiled=complete(source);const sourceRevision=compiled.spans.sourceMap.sourceRevision;
    const from=source.lastIndexOf("point P")+"point ".length;
    const plan=planDslRenameEditsResult({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision}},from,"Q");
    expect(plan.status).toBe("ok");
    if(plan.status==="ok")expect(plan.plan.edits.map(e=>source.slice(e.from,e.to))).toEqual(["P","P"]);

  });

  it("qualifies an element reference that an inner scope would capture", () => {
    const source=["nui 1","point Target=coordinate(x:0,y:0)","namespace G {","point NewName=coordinate(x:1,y:0)",
      "point User=offset(from:Target,dx:1,dy:0)","}"].join("\n");
    const compiled = complete(source);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const result = planDslRenameEditsResult({
      source: { normalizedSource: source, sourceRevision },
      semantic: { compiled, sourceRevision }
    }, source.indexOf("point Target") + "point ".length, "NewName");
    expect(result.status).toBe("ok");
    if(result.status!=="ok")throw Error(result.rejection.reason);
    expect([...result.plan.edits].reverse().reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source))
      .toBe(source.replace("point Target","point NewName").replace("from:Target","from: ::NewName"));
  });

  it("qualifies a namespace rename that would capture its descendant reference", () => {
    const source=["nui 1","namespace Target {","point Child=coordinate(x:0,y:0)","}","namespace Consumer {",
      "namespace NewName {","point Child=coordinate(x:1,y:0)","}","point User=offset(from:Target::Child,dx:1,dy:0)","}"].join("\n");
    const compiled = complete(source);
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const result = planDslRenameEditsResult({
      source: { normalizedSource: source, sourceRevision },
      semantic: { compiled, sourceRevision }
    }, source.indexOf("namespace Target") + "namespace ".length, "NewName");
    expect(result.status).toBe("ok");
    if(result.status!=="ok")throw Error(result.rejection.reason);
    expect([...result.plan.edits].reverse().reduce((text,edit)=>text.slice(0,edit.from)+edit.newText+text.slice(edit.to),source))
      .toBe(source.replace("namespace Target","namespace NewName").replace("from:Target::Child","from: ::NewName::Child"));
  });

  it("does not count a text-invariant descendant reference as an occurrence", () => {
    const source=["nui 1","namespace G {","point P=coordinate(x:0,y:0)","point S=offset(from:P,dx:1,dy:0)","}"].join("\n");
    const compiled=complete(source),sourceRevision=compiled.spans.sourceMap.sourceRevision;
    const plan=planDslRenameEditsResult({source:{normalizedSource:source,sourceRevision},semantic:{compiled,sourceRevision}},
      source.indexOf("namespace G")+"namespace ".length,"H");
    expect(plan.status).toBe("ok");
    if(plan.status==="ok")expect(plan.plan.edits.map(e=>source.slice(e.from,e.to))).toEqual(["G"]);

  });

  it("exposes reason-specific rejected detail types", () => {
    const source = dslTextForElements([
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 0 }
    ]);
    const compiled = complete(source);
    const target = compiled.document.elements.find((element) => element.name === "A")!;
    const analysis = analyzeRename({ sourceText: source, compiled, targetElementId: target.id, newName: "B" });

    expect(analysis.verdict).toBe("rejected");
    if (analysis.verdict !== "rejected") return;
    expect(rejectedDetailLabel(analysis)).toMatch(/:/);
  });
});
