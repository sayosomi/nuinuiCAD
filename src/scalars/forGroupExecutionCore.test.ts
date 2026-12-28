import { describe, expect, it } from "vitest";
import { createForGroupExecutionEnvironment, type ForGroupExecutionFrame } from "@nuinuicad/nui-language";

describe("statement-for execution core", () => {
  it("commits multiple carries from one incoming snapshot", () => {
    const environment = createForGroupExecutionEnvironment(new Map([
      ["a", 1],
      ["b", 2]
    ]));
    environment.run({
      loopScopeId: "scope:loop",
      iterationBindingId: "binding:iteration:i",
      iterationValues: [0],
      generatedStatements: ["body"]
    }, (frame) => {
      const a = frame.read("a");
      const b = frame.read("b");
      frame.commit("a", b as number);
      frame.commit("b", a as number);
    });
    expect(environment.finalValues()).toEqual(new Map([["a", 2], ["b", 1]]));
  });

  it("preserves seeded carries when the source is empty", () => {
    const environment = createForGroupExecutionEnvironment(new Map());
    environment.seed("carry", 7);
    environment.run({
      loopScopeId: "scope:empty",
      iterationBindingId: "binding:iteration:i",
      iterationValues: [],
      generatedStatements: ["body"]
    }, () => undefined);
    expect(environment.finalValues().get("carry")).toBe(7);
  });
});

it("retains only original slots and exact local writes after another actual iteration starts",()=>{
  const environment=createForGroupExecutionEnvironment(new Map([["carry",7],["unneeded",99]]));
  const retained:ForGroupExecutionFrame<number>[]=[];
  const actualFrames:ForGroupExecutionFrame<number>[]=[];
  environment.run({loopScopeId:"loop",iterationBindingId:"i",iterationValues:[1,2],generatedStatements:["body"]},frame=>{
    actualFrames.push(frame);
    frame.declareLocal("local",frame.iterationValue*10);
    retained.push(frame.retain(new Set(["local","carry"]),new Set(["deferred"])));
    if(frame.iterationIndex===1){
      expect(()=>actualFrames[0]!.retain(new Set(),new Set())).toThrow();
      expect(retained[0]!.read("i")).toBe(1);
      expect(retained[0]!.read("local")).toBe(10);
      expect(retained[0]!.read("carry")).toBe(7);
      expect(retained[0]!.read("unneeded")).toBeUndefined();
      expect(retained[0]!.read("deferred")).toBeUndefined();
      retained[0]!.declareLocal("deferred",42);
      expect(retained[0]!.read("deferred")).toBe(42);
      expect(()=>retained[0]!.declareLocal("deferred",43)).toThrow();
      expect(()=>retained[0]!.commit("carry",99)).toThrow();
      expect(retained[1]!.read("deferred")).toBeUndefined();
      expect(frame.read("deferred")).toBeUndefined();
    }
    frame.commit("carry",frame.iterationValue+10);
  });
  expect(environment.finalValues().get("carry")).toBe(12);
  expect(()=>actualFrames[1]!.retain(new Set(),new Set())).toThrow();
  expect(()=>retained[0]!.retain(new Set(),new Set())).toThrow();
});
