import { describe,expect,it } from "vitest";
import { isContainerElementType } from "./containers";
import { elementTypesWithoutOwnDrawableGeometry } from "./elementActivity";
import { runtimeElementPublicationContracts,runtimeElementPublicationContract } from "./runtimeElementPublication";
import type { CadElementType } from "./cadDocumentTypes";
describe("canonical runtime publication role",()=>{
  it("keeps container, mutation, preview and drawable roles separate",()=>{
    const types=Object.keys(runtimeElementPublicationContracts) as CadElementType[];
    for(const type of types){
      const contract=runtimeElementPublicationContract(type);
      expect(contract.kind==="container").toBe(isContainerElementType(type));
      expect(contract.kind==="mutation").toBe(elementTypesWithoutOwnDrawableGeometry.has(type));
      if(contract.kind==="drawable")expect(contract.allowedKinds.length).toBeGreaterThan(0);
    }
    expect(runtimeElementPublicationContract("symmetricCopyLine")).toEqual({kind:"mirror-preview"});
    expect(runtimeElementPublicationContract("materializedPoint")).toEqual({kind:"drawable",allowedKinds:["point"]});
    expect(runtimeElementPublicationContract("materializedPath").kind).toBe("drawable");
    expect(runtimeElementPublicationContract("offsetLine")).toEqual({kind:"drawable",allowedKinds:["offsetLine"]});
    const point=runtimeElementPublicationContract("freePoint");
    if(point.kind!=="drawable")throw Error("Expected point publication");
    expect(Object.isFrozen(runtimeElementPublicationContracts)).toBe(true);
    expect(Object.isFrozen(point)).toBe(true);
    expect(Object.isFrozen(point.allowedKinds)).toBe(true);
    expect(Reflect.set(point.allowedKinds,1,"image")).toBe(false);
    expect(runtimeElementPublicationContract("freePoint")).toEqual({kind:"drawable",allowedKinds:["point"]});

  });
});
