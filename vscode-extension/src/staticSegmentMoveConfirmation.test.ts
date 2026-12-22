import { describe, expect, it } from "vitest";
import { staticSegmentMoveConfirmation } from "./staticSegmentMoveConfirmation";
import type { StaticSegmentCanvasPair, StaticSegmentDisplayFigure, StaticSegmentFormalPair } from "./staticSegmentMoveCommandProof";
const figure=(instance:string,name:string,owner=name):StaticSegmentDisplayFigure=>({
  runtimeId:`${instance}/${owner}`,label:`${instance} › ${name}`,
  relative:{instanceId:`instance:${instance}`,instanceLabel:instance,ownerKey:`declaration:${owner}`,label:name}
});
const layer={id:"default",label:"default"};
const row=(instance:string,other="Rail",owner=other):StaticSegmentCanvasPair=>({
  moved:"back",front:figure(instance,other,owner),back:figure(instance,"Travel"),layers:[layer,layer],fillEligible:[false,false]
});
const occurrence=(text:string,word:string)=>text.split(word).length-1;

describe("static segment order confirmation presentation",()=>{
  it("summarizes the same verified owners and same conditions across two concrete instances in both languages",()=>{
    const rows=[row("One"),row("One","Pieces.Whole"),row("Two"),row("Two","Pieces.Whole")];
    const ja=staticSegmentMoveConfirmation(rows,[],true);
    expect(ja.message).toBe("確認した図形の形状・位置・寸法は変わりません。重なった部分の見た目や、クリック時に選ばれる図形が変わることがあります。");
    expect(ja.detail.startsWith("影響する実体：One、Two")).toBe(true);
    expect(occurrence(ja.detail,"レイヤー：default")).toBe(1);
    expect(ja.detail).toContain("Travel が Rail・Pieces.Whole より奥");
    const en=staticSegmentMoveConfirmation(rows,[],false);
    expect(en.message).toBe("The checked figures keep their shapes, positions and dimensions. Overlapping areas may look different, or a click may select a different figure.");
    expect(en.detail.startsWith("Affected instances: One, Two")).toBe(true);
    expect(en.detail).toContain("Travel behind Rail and Pieces.Whole");
    expect(occurrence(en.detail,"Layers: default")).toBe(1);
  });
  it("never merges equal display names from distinct authored owners or mismatched counterpart sets",()=>{
    const different=[row("One","Rail","first"),row("Two","Rail","second")];
    const detail=staticSegmentMoveConfirmation(different,[],false).detail;
    expect(detail).toContain("Instances: One\n");
    expect(detail).toContain("Instances: Two\n");
    expect(detail).not.toContain("\nInstances: One, Two");
    expect(detail.startsWith("Affected instances: One, Two")).toBe(true);
    const incomplete=staticSegmentMoveConfirmation([row("One"),row("One","Pieces.Whole"),row("Two")],[],false).detail;
    expect(incomplete).toContain("Travel behind Rail and Pieces.Whole\nInstances: One");
    expect(incomplete).toContain("Travel behind Rail\nInstances: Two");
  });
  it("preserves distinct Layer identities, fill conditions, direction, and formal placements",()=>{
    const a=row("One"), b=row("Two");
    const otherLayer={id:"another-default",label:"default"};
    const mixed=[a,{...b,layers:[otherLayer,otherLayer] as const},
      {...row("Three"),fillEligible:[true,false] as const},
      {...row("Four"),moved:"front" as const,front:figure("Four","Travel"),back:figure("Four","Rail")}];
    const formal=(instance:string,placementIndex:number):StaticSegmentFormalPair=>({
      ...row(instance),kind:"svg",outputName:"Cut",outputIndex:0,placement:`G${placementIndex+1} (${placementIndex+1})`,
      groupId:`group:${placementIndex}`,placementIndex
    });
    const result=staticSegmentMoveConfirmation(mixed,[formal("One",0),formal("Two",1)],false);
    expect(result.message).toContain("The checked figures keep their shapes, positions and dimensions.");
    expect(result.message).toContain("Canvas or formal outputs");
    expect(result.message).toContain("click");
    expect(result.detail).toContain("Travel in front of Rail\nInstances: Four");
    expect(result.detail).not.toContain("Instances: One, Two");
    expect(occurrence(result.detail,"Layers: default")).toBe(3); // exact separate conditions; a/Four share
    expect(result.detail).toContain("also depends on fill display (front figure)");
    expect(result.detail).toContain("SVG Cut / G1 (1)");
    expect(result.detail).toContain("SVG Cut / G2 (2)");
    expect(occurrence(result.detail,"Formal outputs (if overlapping)")).toBe(1);
  });
  it("cannot replace a cross-instance relation with an ambiguous relative label",()=>{
    const pair={...row("One"),front:figure("Two","Rail")};
    const result=staticSegmentMoveConfirmation([pair],[],false);
    expect(result.message).toContain("The checked figures keep their shapes, positions and dimensions.");
    expect(result.detail.startsWith("Affected instances: One, Two")).toBe(true);
    expect(result.detail).toContain("One › Travel behind Two › Rail");
    expect(result.detail).not.toContain("Instances:");
  });
  it("does not summarize indistinguishable instance labels as a single known affected instance",()=>{
    const first=row("One");
    const second=row("One");
    const separate=(figure:StaticSegmentDisplayFigure):StaticSegmentDisplayFigure=>({
      ...figure,runtimeId:`distinct:${figure.runtimeId}`,
      relative:{...figure.relative!,instanceId:"distinct:One"}
    });
    const detail=staticSegmentMoveConfirmation([first,{...second,front:separate(second.front),back:separate(second.back)}],[],false).detail;
    expect(detail).not.toContain("Affected instances:");
    expect(occurrence(detail,"Instances: One")).toBe(2);
    expect(occurrence(detail,"Travel behind Rail")).toBe(2);
  });
  it("does not warn about Canvas selection when only formal output has an order change",()=>{
    const svg:StaticSegmentFormalPair={...row("One"),kind:"svg",outputName:"Cut",outputIndex:0,placement:"G1 (1)",groupId:"G1",placementIndex:0};
    const ja=staticSegmentMoveConfirmation([],[svg],true);
    expect(ja.message).toBe("確認した図形の形状・位置・寸法は変わりません。SVG出力で重なった部分の見た目が変わることがあります。");
    expect(ja.detail).not.toContain("クリック位置");
    expect(ja.detail).toContain("Travel が Rail より奥");
    const en=staticSegmentMoveConfirmation([],[svg],false);
    expect(en.message).toBe("The checked figures keep their shapes, positions and dimensions. Overlapping areas in SVG output may look different.");
    expect(en.detail).not.toContain("Selection priority");
    expect(en.message).not.toContain("click");
    expect(en.detail).toContain("SVG Cut / G1 (1)");
    const print:StaticSegmentFormalPair={...svg,kind:"print",outputName:"Paper"};
    expect(staticSegmentMoveConfirmation([],[print],true).message).toBe("確認した図形の形状・位置・寸法は変わりません。印刷出力で重なった部分の見た目が変わることがあります。");
    expect(staticSegmentMoveConfirmation([],[svg,print],false).message).toBe("The checked figures keep their shapes, positions and dimensions. Overlapping areas in SVG and print output may look different.");
  });

});
