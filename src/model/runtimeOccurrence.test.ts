import { expect,it } from "vitest";
import { runtimeErrorTemplateOwner,runtimeTemplateIdsByGeneratedId } from "./runtimeOccurrence";

it("resolves exact generated error owners without decoding identifiers",()=>{
  const rows=runtimeTemplateIdsByGeneratedId([{generatedElementId:"drawable",templateElementId:"Template"}]);
  expect(runtimeErrorTemplateOwner({elementId:"ordinary"},rows)).toBe("ordinary");
  expect(runtimeErrorTemplateOwner({elementId:"drawable"},rows)).toBe("Template");
  expect(runtimeErrorTemplateOwner({elementId:"arbitrary-control-id",generatedTemplateElementId:"Control"},rows)).toBe("Control");
  expect(runtimeErrorTemplateOwner({elementId:"drawable",generatedTemplateElementId:"Different"},rows)).toBeNull();
  expect(runtimeErrorTemplateOwner({elementId:"drawable",generatedTemplateElementId:"Template"},rows)).toBe("Template");
});
