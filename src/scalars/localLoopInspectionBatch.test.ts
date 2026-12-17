import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";
import { queryDslLocalModuleRangeConstInstances } from "../../packages/nui-language/src/dsl/dslEvaluationResultQuery";
import { localLoopInspectionSelectorFor } from "./localLoopInspectionCapture";
import { parseModuleLoopInspectionBatchSelector } from "./localLoopInspectionPayload";

const request = () => {
  const source = [
    "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
    "  }", "}", "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
  ].join("\n");
  const snapshot = createNuiLanguageSession(source).runtimeEvaluationSnapshot();
  const proven = snapshot && queryDslLocalModuleRangeConstInstances(snapshot.compiled, {line: 3, character: 12});
  if (proven?.length !== 2) throw new Error("expected two compiler-proven owners");
  const [first, second] = proven.map(localLoopInspectionSelectorFor);
  return {kind: "module-instances", instances: [first!, second!] as const};
};

describe("#2468 internal Module iteration inspection batch", () => {
  it("accepts distinct compiler-proven ordered references to the same expression", () => {
    const batch = request();
    expect(parseModuleLoopInspectionBatchSelector(batch)).toEqual(batch);
  });
  it("refuses duplicate owners, reordered execution and unexpected fields", () => {
    const batch = request();
    const [first, second] = batch.instances;
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[first, first]})).toBeUndefined();
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[second, first]})).toBeUndefined();
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[first, {...second, display: true}]})).toBeUndefined();
  });
  it("refuses another binding address that does not identify the same authored selection", () => {
    const batch = request();
    const [first, second] = batch.instances;
    expect(parseModuleLoopInspectionBatchSelector({...batch, instances:[first, {...second,
      selected: {...second.selected, kind: "const-expression", targetPath: [{role:"left"}],
        targetSpan:{start: 0, end: 1}}
    }]})).toBeUndefined();
  });
});
