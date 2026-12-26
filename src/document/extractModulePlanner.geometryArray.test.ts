import { describe, expect, it } from "vitest";
import { compileDslDocument, createDslSemanticOccurrenceIndex, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { planExtractModule } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { applyLineSplices, isLastGoodDslDocument, reconcileStatements } from "@nuinuicad/nui-language/document";

const REVISION = 75;

const compileCurrent = (source: string, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: REVISION }, authored);
  const ids = new Map(parsed.statements.map((_, index) => [index, `extract-array:${index}`]));
  const compiled = compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    sourceRevision: REVISION,
    assignedElementIds: ids,
    assignedStatementIds: ids
  });
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.bindingIssueDiagnostics?.filter((diagnostic) => diagnostic.severity === "error") ?? []).toEqual([]);
  expect(compiled.statementMap).not.toBeNull();
  return compiled;
};

const statementIdAt = (compiled: CompiledDslDocument, index: number): string => {
  const id = compiled.statementMap?.statementIdByStatementIndex?.get(index);
  if (!id) throw new Error(`missing statement id at ${index}`);
  return id;
};

const plan = (source: string, selectedIndexes: readonly number[], authored?: true) => {
  const compiled = compileCurrent(source, authored);
  return planExtractModule({
    source: { normalizedSource: source, sourceRevision: REVISION },
    compiled,
    statementIds: selectedIndexes.map((index) => statementIdAt(compiled, index)),
    moduleName: "Extracted",
    instanceName: "Part"
  });
};

describe("planExtractModule checkpoint 3 geometry arrays", () => {
  it("preserves the exact array dependency type, exports the moved array, and rewrites an outside array reference", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const source: line[] = [A]",
      "const moved: path[] = source",
      "const after: path[] = moved"
    ].join("\n");

    const result = plan(source, [3], true);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText, dependency.argumentSource])).toEqual([
      ["source", "line[]", "source"]
    ]);
    expect(result.exports.map((entry) => entry.name)).toEqual(["moved"]);
    const nextSource = applyLineSplices(source, result.splices);
    expect(nextSource).toBe([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const source: line[] = [A]",
      "module Extracted(source: line[]) {",
      "  const moved: path[] = source",
      "  export {",
      "    moved: moved,",
      "  }",
      "}",
      "instance Part = Extracted(source: source)",
      "const after: path[] = Part.moved"
    ].join("\n"));
    const next = compileCurrent(nextSource, true);
    const part = next.moduleSemanticAnalysis?.instances.find(instance => instance.name === "Part");
    const moved = next.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.find(array => array.name === "moved");
    const after = next.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.find(array => array.name === "after");
    expect(part?.statementId).toBeDefined();
    expect(moved?.statementId).toBeDefined();
    expect(after?.value).toMatchObject({ kind: "alias", targetValueId: JSON.stringify(["module-array-export", part?.statementId, "moved"]) });
    const extracted = next.moduleSemanticAnalysis?.definitions.find(definition => definition.name === "Extracted");
    const slot = extracted?.sourceExportEntries?.[0];
    expect(slot).toMatchObject({ name: "moved", targetStatementId: moved?.statementId, entryIndex: 0 });
    const receiverStart = nextSource.indexOf("Part.moved");
    const occurrences = createDslSemanticOccurrenceIndex(next).occurrences;
    expect(occurrences).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "reference", from: receiverStart, to: receiverStart + 4,
        identity: { kind: "module", target: { kind: "moduleInstance", statementId: part?.statementId } } }),
      expect.objectContaining({ kind: "reference", from: receiverStart + 5, to: receiverStart + 10,
        identity: { kind: "module", target: { kind: "moduleExportSlot", statementId: slot?.blockStatementId,
          moduleStatementId: extracted?.statementId, entryIndex: 0 } } })
    ]));
    for (const bad of ["Part::moved", "Part#moved", "Part?.moved", "Part.missing"]) {
      const text = nextSource.replace("Part.moved", bad);
      const parsed = parseDslSnapshot({ normalizedSource: text, sourceRevision: REVISION }, true);
      expect(compileDslDocument(text, { preparsed: parsed, stagedRootScalarReferenceRoles: true,
        assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `bad-array:${i}`]))
      }).diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    }
  });

  it("#3103 preserves the callee label when a moved collection is an outside shorthand argument",()=>{
    const source=["nui 1","module M(lines:line[]) {","}",
      "line A=segment(start:(0,0),end:(10,0))","const lines:line[]=[A]","instance Caller=M(lines)"].join("\n");
    const result=plan(source,[4],true);
    expect(result.status,JSON.stringify(result)).toBe("planned");
    if(result.status!=="planned")return;
    expect(result.exports.map(entry=>entry.name)).toEqual(["lines"]);
    const transformed=applyLineSplices(source,result.splices);
    expect(transformed).toContain("instance Caller=M(lines: Part.lines)");
    expect(compileCurrent(transformed,true).diagnostics).toEqual([]);
  });

  it("extracts a direct point-array literal without inventing runtime scalar semantics when authored identity is available", () => {
    const source = [
      "nui 1",
      "line IdentityAnchor = segment(start: (0, 0), end: (1, 0))",
      "const points: point[] = [(0, 0), (10, 5)]"
    ].join("\n");

    const result = plan(source, [2]);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies).toEqual([]);
    expect(result.exports).toEqual([]);
    expect(applyLineSplices(source, result.splices)).toBe([
      "nui 1",
      "line IdentityAnchor = segment(start: (0, 0), end: (1, 0))",
      "module Extracted() {",
      "  const points: point[] = [(0, 0), (10, 5)]",
      "}",
      "instance Part = Extracted()"
    ].join("\n"));
  });

  it("uses the existing singular geometry interface for geometry referenced inside an array literal", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const moved: path[] = [A]"
    ].join("\n");

    const result = plan(source, [2]);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText, dependency.argumentSource])).toEqual([
      ["A", "line", "A"]
    ]);
    expect(applyLineSplices(source, result.splices)).toContain("module Extracted(A: line) {");
    expect(applyLineSplices(source, result.splices)).toContain("  const moved: path[] = [A]");
  });

  it("keeps a selected array-to-array reference internal while preserving outside singular geometry parameterization", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const first: line[] = [A]",
      "const second: path[] = first"
    ].join("\n");

    const result = plan(source, [2, 3]);
    expect(result.status).toBe("planned");
    if (result.status !== "planned") return;

    expect(result.dependencies.map((dependency) => [dependency.name, dependency.typeText])).toEqual([
      ["A", "line"]
    ]);
    expect(result.exports).toEqual([]);
    const next = applyLineSplices(source, result.splices);
    expect(next).toContain("module Extracted(A: line) {");
    expect(next).toContain("  const first: line[] = [A]");
    expect(next).toContain("  const second: path[] = first");
  });
});

describe("#3114 Extract exact qualified geometry collection instance identity",()=>{
 for(const prefix of ["N::","::N::"])it(prefix+" moved instance",()=>{
  const source=["nui 1","module M(lines:line[]) {","line Echo=segment(start:lines[0]#start,end:lines[0]#end)","}",
    "line Base=segment(start:(0,0),end:(10,0))","const lines:line[]=[Base]","namespace N {","line Other=segment(start:(0,5),end:(10,5))","const lines:line[]=[Other]","}",
    `instance Source=M(lines: ${prefix}lines)`].join("\n");
  const compiled=compileCurrent(source,true);
  const index=compiled.statements.findIndex(s=>s.kind==="moduleInstance"&&s.name==="Source");
  const id=statementIdAt(compiled,index);
  const result=planExtractModule({source:{normalizedSource:source,sourceRevision:REVISION},compiled,statementIds:[id],moduleName:"Extracted",instanceName:"Part"});
  expect(result.status,result.status==="rejected"?JSON.stringify(result):"").toBe("planned");
  if(result.status!=="planned")return;
  expect(result.dependencies.map(d=>d.typeText)).toEqual(["line[]"]);
  const nextSource=applyLineSplices(source,result.splices);
  expect(nextSource).toContain("instance Source=M(lines: lines)");
  expect(nextSource).toContain(`instance Part = Extracted(lines: ${prefix}lines)`);
  const parsed=parseDslSnapshot({normalizedSource:nextSource,sourceRevision:REVISION+1},true);
  const reconciled=reconcileStatements({oldStatements:compiled.statements,oldLines:compiled.sourceLines,
    oldElementIds:compiled.statementMap!.elementIdByStatementIndex,oldStatementIds:compiled.statementMap!.statementIdByStatementIndex,
    newStatements:parsed.statements,newLines:nextSource.split("\n")});
  const after=compileDslDocument(nextSource,{preparsed:parsed,sourceRevision:REVISION+1,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:reconciled.assignedIds,assignedElementIds:reconciled.assignedIds});
  expect(after.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const moved=after.moduleSemanticAnalysis?.instances.find(instance=>instance.name==="Source");
  const wrapper=after.moduleSemanticAnalysis?.instances.find(instance=>instance.name==="Part");
  expect(moved?.statementId).toBe(id);
  expect(wrapper?.statementId).not.toBe(id);
  expect(moved?.callee?.definitionStatementId).toBe(compiled.moduleSemanticAnalysis?.instances.find(instance=>instance.name==="Source")?.callee?.definitionStatementId);
  const evaluate=(doc:CompiledDslDocument)=>{
    if(!isLastGoodDslDocument(doc))throw Error("expected last-good compiled document");
    const result=evaluateElements(doc.document!.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
    expect(result.errors).toEqual([]);
    return [...result.computedGeometry.values()].find(row=>row.kind==="line"&&row.name==="Echo");
  };
  expect(evaluate(compiled)).toMatchObject({start:{x:0,y:5},end:{x:10,y:5}});
  expect(evaluate(after)).toMatchObject({start:{x:0,y:5},end:{x:10,y:5}});
 });
});
