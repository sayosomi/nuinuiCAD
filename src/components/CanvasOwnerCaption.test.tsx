import { fireEvent,render,screen,within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe,expect,it,vi } from "vitest";
import { CanvasOwnerPath } from "./CanvasOwnerCaption";
import { CanvasOverlapCandidateMenu } from "./CanvasOverlapCandidateMenu";
import { referencePickBrowseTree,visibleReferencePickBrowseRows } from "../vscode/referencePickCandidatePresentation";
import { VSCodeReferencePickCandidateTree } from "../vscode/VSCodeReferencePickCandidateTree";
import type { SourceLexicalCaption } from "../model/sourceLexicalCaptions";
import type { ReferencePickCandidateMenuHit } from "../vscode/referencePickCandidatePresentation";

const namespace:SourceLexicalCaption={id:"ns",label:"Same",kind:"namespace"};
const kinds=["instance","extract","transformCopy","for","if","else"] as const;
describe("typed Canvas owner captions",()=>{
  it("preserves text but distinguishes equal labels without assuming the theme colour",()=>{
    const captions=[namespace,...kinds.map(kind=>({id:kind,label:"Same",kind}))];
    const view=render(<CanvasOwnerPath captions={captions}/>);
    const nodes=view.container.querySelectorAll(".canvas-owner-caption");
    expect([...nodes].map(node=>[node.textContent,node.getAttribute("data-owner-kind")])).toEqual(captions.map(c=>[c.label,c.kind]));
    expect(view.container.textContent).toBe(captions.map(c=>c.label).join(" › "));
    const css=readFileSync(resolve(process.cwd(),"src/styles.css"),"utf8");
    expect(css).toMatch(/\.canvas-owner-caption\[data-owner-kind="namespace"\]\s*\{\s*font-weight:\s*400;\s*\}/);
    expect(css).toMatch(/\.canvas-owner-caption:not\(\[data-owner-kind="namespace"\]\)\s*\{\s*font-weight:\s*600;\s*\}/);
  });
  it("renders same-name ordinary overlap candidates with typed owner emphasis and exact selection",()=>{
    const activate=vi.fn();
    const view=render(<CanvasOverlapCandidateMenu anchor={{x:40,y:40}} candidates={[
      {id:"one",name:"Tip",detail:"point",groupPath:"Same",groupCaptions:[namespace]},
      {id:"two",name:"Tip",detail:"point",groupPath:"Same",groupCaptions:[{id:"instance",label:"Same",kind:"instance"}]}
    ]} activeIndex={0} viewportSize={{width:300,height:300}} idPrefix="overlap" ariaLabel="Overlaps"
      className="canvas-overlap-candidate-menu--ordinary" onFocusViewport={vi.fn()} onActivate={activate}/>);
    const rows=within(screen.getByRole("listbox",{name:"Overlaps"})).getAllByRole("option");
    expect(rows.map(row=>row.querySelector(".canvas-overlap-candidate-menu__group-path")?.textContent)).toEqual(["Same","Same"]);
    expect(rows.map(row=>row.querySelector("[data-owner-kind]")?.getAttribute("data-owner-kind"))).toEqual(["namespace","instance"]);
    fireEvent.click(rows[1]!);expect(activate).toHaveBeenCalledWith(1);
    view.unmount();
  });
  it("carries the exact kind through tree and flattened Copy labels, not through a string heuristic",()=>{
    const hits:ReferencePickCandidateMenuHit[]=[
      {candidateElementId:"a",option:{kind:"geometry",label:"Same::Tip",reference:{base:"Same::Tip"},
        presentationPath:{scopes:[namespace],name:"Tip"}}},
      ...(["instance","extract","transformCopy"] as const).map((kind,index):ReferencePickCandidateMenuHit=>({
        candidateElementId:`b${index}`,option:{kind:"geometry",label:"Same.Tip",
          reference:{base:"Same::Tip",authoredMember:{receiver:"Same",name:"Tip"}},
          presentationPath:{scopes:[{id:kind,label:"Same",kind}],name:"Tip"}}
      }))
    ];
    const tree=referencePickBrowseTree(hits,true);
    expect(tree.map(node=>[node.label,node.scopeKind])).toEqual([
      ["Same","namespace"],["Same","instance"],["Same","extract"],["Same","transformCopy"]
    ]);
    const expand=new Set<string>();
    const rows=visibleReferencePickBrowseRows(tree,expand);
    const view=render(<VSCodeReferencePickCandidateTree anchor={{x:50,y:50}} viewportSize={{width:400,height:300}} rows={rows} expanded={expand}
      activeId={tree[0]!.id} ariaLabel="Kinds" detailFor={()=>""} onActivate={vi.fn()} onRestoreFocus={vi.fn()}/>);
    expect(within(screen.getByRole("tree",{name:"Kinds"})).getAllByRole("treeitem").map(row=>
      row.querySelector("[data-owner-kind]")?.getAttribute("data-owner-kind"))).toEqual(["namespace","instance","extract","transformCopy"]);
    view.unmount();
    const flat=referencePickBrowseTree(hits,true,false);
    expect(flat.map(node=>node.label)).toEqual(["Same::Tip","Same.Tip","Same.Tip","Same.Tip"]);
    expect(flat.map(node=>node.labelParts?.map(part=>part.text).join(""))).toEqual(flat.map(node=>node.label));
    expect(flat.map(node=>node.labelParts?.[0]?.kind)).toEqual(["namespace","instance","extract","transformCopy"]);
  });
});
