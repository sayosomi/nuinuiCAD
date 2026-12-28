import {describe,expect,it,vi} from "vitest";
import {selectionCommandDefinitions} from "./selectionCommandDefinitions";

describe("Select Belonging Range command",()=>{
  it("uses current canonical Canvas authority instead of legacy parentGroupId",()=>{
    const selectBelongingRange=vi.fn(()=>true);
    expect(selectionCommandDefinitions.selectParentGroup.run({selectBelongingRange})).toBe(true);
    expect(selectBelongingRange).toHaveBeenCalledTimes(1);
    expect(selectionCommandDefinitions.selectParentGroup.run()).toBe(false);
  });
});
