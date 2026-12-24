import { beforeEach,describe,expect,it } from "vitest";
import { expectSemanticallyEqualDocuments } from "@nuinuicad/nui-language";
import { applyRandomOp,generateDocumentSource,type RandomOp } from "@nuinuicad/nui-language/document";
import { initialCadDocumentState,useCadDocumentStore } from "./cadDocumentStore";
import type { CadElement } from "../types/geometry";

beforeEach(()=>useCadDocumentStore.setState(initialCadDocumentState()));
const state=()=>useCadDocumentStore.getState();
const commit=(elements:readonly CadElement[])=>{
  const receipt=state().commitDocumentChange({elements:[...elements]});
  expect(receipt.status).toBe("applied");
};
const minimal=["nui 1","point Keep=coordinate(x:9,y:9)",
  "point PC = coordinate(","  x: 5,","  y: 5",")",
  "// outside remains","","if (0 == 0) {","  // inside deletes",
  "  point Child = coordinate(x: 0, y: 2)","}","// after remains"].join("\n");
describe("#2984 independent physical comment ownership",()=>{
  it("keeps the outside physical lines outside a pre-existing block during reparent and subsequent deletion",()=>{
    state().commitText(minimal,"test");
    expect(state().sourceText).toBe(minimal);
    const point=state().elements.find(e=>e.name==="PC")!;
    const keep=state().elements.find(e=>e.name==="Keep")!;
    const group=state().elements.find(e=>e.type==="conditionalGroup")!;
    const child=state().elements.find(e=>e.name==="Child")!;
    const moved={...point,parentGroupId:group.id,conditionalBranch:"then" as const};
    commit([keep,group,moved,child]);
    const movedSource=state().sourceText;
    expect(state().elements.find(e=>e.id===point.id)?.parentGroupId).toBe(group.id);
    expect(state().elements.find(e=>e.id===child.id)?.parentGroupId).toBe(group.id);
    expect(movedSource).toBe(["nui 1","point Keep=coordinate(x:9,y:9)",
      "// outside remains","","if (0 == 0) {","  // inside deletes",
      "  point PC = coordinate(","    x: 5,","    y: 5,","  )",
      "  point Child = coordinate(x: 0, y: 2)","}","// after remains"].join("\n"));
    commit([state().elements.find(e=>e.id===keep.id)!]);
    const deletedSource=state().sourceText;
    expect(deletedSource).toBe(["nui 1","point Keep=coordinate(x:9,y:9)","// outside remains","","// after remains"].join("\n"));
    expect(state().elements.map(e=>e.id)).toEqual([keep.id]);
    // History reparses deleted declarations; compare the restored authored
    // model and its current parent relation, not an ID no longer present
    // when the document was restored. Surviving IDs were checked above.
    const expectMovedModel=()=>{
      const restoredGroup=state().elements.find(e=>e.type==="conditionalGroup")!;
      expect(restoredGroup).toBeDefined();
      expect(state().elements.find(e=>e.name==="PC")).toMatchObject({type:"freePoint",x:5,y:5,parentGroupId:restoredGroup.id,conditionalBranch:"then"});
      expect(state().elements.find(e=>e.name==="Child")).toMatchObject({type:"freePoint",x:0,y:2,parentGroupId:restoredGroup.id,conditionalBranch:"then"});
    };
    state().undo();expect(state().sourceText).toBe(movedSource);expectMovedModel();
    state().undo();expect(state().sourceText).toBe(minimal);
    expect(state().elements.find(e=>e.name==="PC")).toMatchObject({type:"freePoint",x:5,y:5});
    expect(state().elements.find(e=>e.name==="PC")?.parentGroupId).toBeUndefined();
    state().redo();expect(state().sourceText).toBe(movedSource);expectMovedModel();
    state().redo();expect(state().sourceText).toBe(deletedSource);
    expect(state().elements.map(e=>[e.name,e.type])).toEqual([["Keep","freePoint"]]);
  });
  it.each([
    {label:"single-line",pointSource:["point PC = coordinate(x:5,y:5) // authoredPC"],comments:["// authoredPC"]},
    {label:"continuation",pointSource:["point PC = coordinate(","  x: 5, // authoredX","  y: 5",") // authoredPC"],comments:["// authoredX","// authoredPC"]}
  ])("preserves $label statement comments when the original point moves across the boundary",({pointSource,comments})=>{
    const source=["nui 1","point Keep=coordinate(x:9,y:9)",...pointSource,"// exterior remains","",
      "if (0 == 0) {","  // inside deletes","  point Child = coordinate(x:0,y:2)","}"].join("\n");
    state().commitText(source,"test");
    expect(state().sourceText).toBe(source);
    const [keep,point,group,child]=state().elements;
    commit([keep!,group!,{...point!,parentGroupId:group!.id,conditionalBranch:"then" as const},child!]);
    const moved=state().sourceText;
    const start=moved.indexOf("  point PC");
    const end=moved.indexOf("  point Child");
    expect(start).toBeGreaterThan(moved.indexOf("if (0 == 0) {"));
    expect(end).toBeGreaterThan(start);
    expect(moved).toContain("// exterior remains\n\nif (0 == 0) {");
    for(const comment of comments){
      expect(moved.split(comment)).toHaveLength(2);
      expect(moved.slice(start,end)).toContain(comment);
    }
    expect(state().elements.find(e=>e.id===point!.id)).toMatchObject({parentGroupId:group!.id,x:5,y:5});
    state().undo();expect(state().sourceText).toBe(source);
    state().redo();expect(state().sourceText).toBe(moved);
  });
  it("retains an unchanged authored statement when same-scope reordering moves its row",()=>{
    const source=["nui 1","point A=coordinate(x:0,y:0) // own A","point B=coordinate(x:1,y:1)",
      "// exterior remains","point C=coordinate(x:2,y:2)"].join("\n");
    state().commitText(source,"test");
    const [a,b,c]=state().elements;
    commit([b!,c!,a!]);
    expect(state().sourceText).toBe(["nui 1","point B=coordinate(x:1,y:1)","// exterior remains",
      "point C=coordinate(x:2,y:2)","point A=coordinate(x:0,y:0) // own A"].join("\n"));
    expect(state().elements.map(e=>e.id)).toEqual([b!.id,c!.id,a!.id]);
    state().undo();expect(state().sourceText).toBe(source);
  });
  it("retains the existing else delimiter and following exterior comment when a point enters from below",()=>{
    const source=["nui 1","point Keep = coordinate(x:9,y:9)","if (0 == 0) {",
      "  point T = coordinate(x:1,y:1)","} else {","  // else-owned",
      "  point E = coordinate(x:2,y:2)","}","// exterior remains","",
      "point PC = coordinate(x:5,y:5)"].join("\n");
    state().commitText(source,"test");
    const group=state().elements.find(e=>e.type==="conditionalGroup")!;
    const point=state().elements.find(e=>e.name==="PC")!;
    const keep=state().elements.find(e=>e.name==="Keep")!;
    const others=state().elements.filter(e=>e.id!==point.id);
    commit([...others,{...point,parentGroupId:group.id,conditionalBranch:"else" as const}]);
    expect(state().elements.find(e=>e.id===point.id)).toMatchObject({parentGroupId:group.id,conditionalBranch:"else"});
    expect(state().sourceText).toContain("} else {\n  // else-owned");
    expect(state().sourceText).toContain("}\n// exterior remains\n");
    const moved=state().sourceText;
    commit([keep]);
    expect(state().sourceText).toBe("nui 1\npoint Keep = coordinate(x:9,y:9)\n// exterior remains\n");
    state().undo();expect(state().sourceText).toBe(moved);
    state().undo();expect(state().sourceText).toBe(source);
  });
  it.each<{label:string;operations:RandomOp[]}>([
    {label:"initial CI witness",operations:[{kind:"deleteLeaf",a:373,b:0},{kind:"reparent",a:115,b:0},{kind:"deleteSubtree",a:0,b:0}]},
    {label:"#2987 CI witness",operations:[{kind:"reparent",a:48,b:0},{kind:"deleteSubtree",a:0,b:0},{kind:"updateAttr",a:0,b:0}]}
  ])("preserves the fixed $label with every Store edit applied",({operations})=>{
    const generated=generateDocumentSource({pointCount:4,groupCount:1,withIf:true,withFor:true,withLayout:true,unnamedCount:1,noiseEvery:3,withContinuation:true});
    state().commitText(generated.source,"test");
    const history=[state().sourceText];
    for(const op of operations){
      const result=applyRandomOp(state().doc.document,op);
      expect(state().commitDocumentChange({elements:result.document.elements,layouts:result.document.layouts,
        printOutputs:result.document.printOutputs,svgOutputs:result.document.svgOutputs,evaluationLimitIndex:result.document.evaluationLimitIndex}).status).toBe("applied");
      expectSemanticallyEqualDocuments(state().doc.document,result.document);
      expect(state().elements.map(element=>[element.id,element.parentGroupId])).toEqual(
        result.document.elements.map(element=>[element.id,element.parentGroupId]));
      history.push(state().sourceText);
      for(const comment of generated.noiseLines)expect(state().sourceText.split("\n").filter(line=>line.trim()===comment.trim())).toHaveLength(1);
    }
    const last=state().sourceText;
    for(const prior of history.slice(0,-1).reverse()){state().undo();expect(state().sourceText).toBe(prior);}
    for(const after of history.slice(1)){state().redo();expect(state().sourceText).toBe(after);}
    expect(state().sourceText).toBe(last);
  });
});
