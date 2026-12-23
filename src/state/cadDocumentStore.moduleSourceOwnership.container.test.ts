import { beforeEach, describe, expect, it } from "vitest";
import type { CadElement } from "../types/geometry";
import { initialCadDocumentState, useCadDocumentStore } from "./cadDocumentStore";

const groupModuleSource = [
  "nui 1",
  "module M() {",
  "  namespace G {",
  "    point P = coordinate(x: 0, y: 0)",
  "  }",
  "}",
  "instance First = M()",
  "instance Second = M()"
].join("\n");

const forModuleSource = [
  "nui 1",
  "module M() {",
  "  // keep this for source comment",
  "  for i in range(min: 0, max: 1, step: 1) {",
  "    point P = coordinate(x: i, y: 0)",
  "  }",
  "}",
  "instance First = M()",
  "instance Second = M()"
].join("\n");

const seed = (source: string) => {
  useCadDocumentStore.getState().commitText(source, "test");
  useCadDocumentStore.setState({ past: [], future: [] });
};

const elementNamed = (name: string, parentGroupId?: string) =>
  useCadDocumentStore.getState().elements.find((element) =>
    element.name === name && (parentGroupId === undefined || element.parentGroupId === parentGroupId)
  );

describe("module source-owned container argument insertion", () => {
  beforeEach(() => {
    useCadDocumentStore.setState(initialCadDocumentState());
  });

  it("keeps a pure namespace out of runtime containers and rejects a forged activity edit", () => {
    seed(groupModuleSource);
    const before=useCadDocumentStore.getState();
    const owner=before.doc.sourceLexicalNamespace?.allDeclarations.find(declaration=>declaration.kind==="namespace"&&declaration.name==="G");
    expect(owner).toBeDefined();
    expect(before.elements.some(element=>element.id===owner!.statementId||element.name==="G")).toBe(false);
    useCadDocumentStore.getState().updateElement(owner!.statementId,{activity:"hidden",enabled:true,visible:false});
    expect(useCadDocumentStore.getState().sourceText).toBe(before.sourceText);
    expect(useCadDocumentStore.getState().past).toEqual(before.past);
    const first=elementNamed("First")!;
    const point=elementNamed("P",first.id)!;
    expect(point).toBeDefined();
    useCadDocumentStore.getState().updateElement(point.id,{x:7});
    const after=useCadDocumentStore.getState();
    expect(after.sourceText).toContain("namespace G {");
    expect(after.elements.filter(element=>element.name==="P").map(element=>(element as Extract<CadElement,{type:"freePoint"}>).x)).toEqual([7,7]);
  });

  it("updates the required for step without changing the body", () => {
    seed(forModuleSource);
    const first = elementNamed("First")!;
    const loop = useCadDocumentStore.getState().elements.find((element) => element.type === "forGroup" && element.parentGroupId === first.id)!;

    useCadDocumentStore.getState().updateElement(loop.id, { step: 2 } as Partial<CadElement>);

    const state = useCadDocumentStore.getState();
    expect(state.sourceText).toContain("// keep this for source comment");
    expect(state.sourceText).toContain("for i in range(min: 0, max: 1, step: 2) {");
    expect(state.sourceText).toContain("point P = coordinate(x: i, y: 0)");
    expect(state.sourceText).toContain("instance First = M()");
    expect(state.sourceText).toContain("instance Second = M()");
    expect(state.sourceText.match(/for i in range/g)).toHaveLength(1);
    expect(state.elements.filter((element) => element.type === "forGroup").map((element) => (element as Extract<CadElement, { type: "forGroup" }>).step)).toEqual([2, 2]);
  });

});
