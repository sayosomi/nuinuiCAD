import type { StaticSegmentCanvasPair, StaticSegmentDisplayFigure, StaticSegmentDisplayPair, StaticSegmentFormalPair } from "./staticSegmentMoveCommandProof";

type ScopedPair = StaticSegmentDisplayPair & { scopeKey: string; scope: string; condition: string };
type Relationship = {
  scopeKey: string;
  scope: string;
  condition: string;
  moved: StaticSegmentDisplayFigure;
  others: StaticSegmentDisplayFigure[];
  direction: "front" | "back";
  instances: string[];
};

/** Collapse only rows with the same verified identity, direction and display
 * condition. Multiple different counterparts can share one relation, but
 * never merge two distinct declaration or instance IDs because they have the
 * same spelling. This is presentation, not a relaxation of the proof. */
const relationships = (pairs: readonly ScopedPair[]): Relationship[] => {
  const occurrenceGroups = new Map<string, Relationship>();
  for (const pair of pairs) {
    const moved = pair[pair.moved], other = pair[pair.moved === "front" ? "back" : "front"];
    const relative = moved.relative && other.relative && moved.relative.instanceId === other.relative.instanceId ? moved.relative : undefined;
    const key = JSON.stringify([pair.scopeKey, pair.moved, moved.runtimeId, relative?.instanceId]);
    let group = occurrenceGroups.get(key);
    if (!group) {
      group = { scopeKey:pair.scopeKey, scope:pair.scope, condition:pair.condition, direction:pair.moved,
        moved, others:[], instances:relative ? [relative.instanceLabel] : [] };
      occurrenceGroups.set(key,group);
    }
    if (!group.others.some(figure=>figure.runtimeId===other.runtimeId)) group.others.push(other);
  }
  const groups: Relationship[] = [];
  const equivalents = new Map<string, Relationship>();
  for (const relation of occurrenceGroups.values()) {
    const relative = relation.moved.relative;
    // Cross-instance compression requires the identical set of authored
    // counterpart owners and their exact relative labels in *each* instance.
    if (!relation.instances.length || !relative || relation.others.some(figure=>
        !figure.relative || figure.relative.instanceId!==relative.instanceId)) { groups.push(relation); continue; }
    const key=JSON.stringify([relation.scopeKey,relation.direction,relative.ownerKey,relative.label,
      relation.others.map(figure=>JSON.stringify([figure.relative!.ownerKey,figure.relative!.label])).sort()]);
    const prior=equivalents.get(key);
    if (prior && !prior.instances.includes(relative.instanceLabel)) prior.instances.push(relative.instanceLabel);
    else { equivalents.set(key,relation); groups.push(relation); }
  }
  return groups;
};
const list = (items: readonly string[], ja: boolean): string => ja ? items.join("・")
  : items.length<2 ? items.join("") : items.length===2 ? items.join(" and ") : `${items.slice(0,-1).join(", ")}, and ${items.at(-1)}`;
const relationText = (relation: Relationship, ja: boolean) => {
  const relative=relation.instances.length>0;
  const moved=relative?relation.moved.relative!.label:relation.moved.label;
  const others=list(relation.others.map(figure=>relative?figure.relative!.label:figure.label),ja);
  return ja ? `${moved} が ${others} より${relation.direction==="front"?"手前":"奥"}`
    : `${moved} ${relation.direction==="front"?"in front of":"behind"} ${others}`;
};

export const staticSegmentMoveConfirmation = (canvas: readonly StaticSegmentCanvasPair[], formal: readonly StaticSegmentFormalPair[], ja: boolean) => {
  const canvasRows=relationships(canvas.map(pair=>{
    // Distinct Layer IDs/eligibility are distinct conditions, even when the
    // current localized display names happen to match.
    const [frontLayer,backLayer]=pair.layers;
    const labels=frontLayer.id===backLayer.id ? frontLayer.label : ja
      ? `手前 ${frontLayer.label}、奥 ${backLayer.label}` : `front ${frontLayer.label}, back ${backLayer.label}`;
    const [frontFill,backFill]=pair.fillEligible;
    const fill=frontFill||backFill ? ja
      ? `、塗り表示にも依存（${frontFill&&backFill?"両方":frontFill?"手前":"奥"}）`
      : `; also depends on fill display (${frontFill&&backFill?"both figures":frontFill?"front figure":"back figure"})`
      : "";
    return {...pair,scopeKey:JSON.stringify(["canvas",pair.layers.map(layer=>layer.id),pair.fillEligible]),scope:"Canvas",
      condition:ja?`両方を表示して重なった場合（レイヤー：${labels}${fill}）`
        :`Both visible and overlapping. Layers: ${labels}${fill}.`};
  }));
  const formalRows=relationships(formal.map(pair=>({...pair,
    scopeKey:JSON.stringify(["formal",pair.kind,pair.outputIndex,pair.placementIndex,pair.groupId]),
    scope:`${pair.kind==="svg"?"SVG":ja?"印刷":"Print"} ${pair.outputName} / ${pair.placement}`,
    condition:ja?"重なった場合":"If they overlap."})));
  const rows=[...canvasRows,...formalRows];
  const first=rows[0];
  if (!first) return {message:"",detail:""};
  const firstText=relationText(first,ja);
  const multiple=rows.some(row=>relationText(row,ja)!==firstText);
  const message=ja?`移動すると ${firstText}になります${multiple?"（ほか）":"。"}`
    :`Moving puts ${firstText}${multiple?" (and other order changes).":"."}`;
  const detail:string[]=[];
  // A condition is written once for its exact group, regardless of how many
  // concrete figures or relations it contains. Separate output/placement
  // groups remain explicit and never inherit Canvas visibility assumptions.
  const append=(groups: readonly Relationship[], canvasSection: boolean)=>{
    const scopes=new Map<string,Relationship[]>();
    for(const group of groups){
      const entries=scopes.get(group.scopeKey)??[];entries.push(group);scopes.set(group.scopeKey,entries);
    }
    if (groups.length) detail.push(canvasSection?"Canvas":ja?"SVG・印刷（重なった場合）":"Formal outputs (if overlapping)");
    let firstGroup=true;
    for(const same of scopes.values()){
      const section=same[0]!;
      if(!firstGroup) detail.push("");
      firstGroup=false;
      if(!canvasSection) detail.push(section.scope);
      for(const row of same){
        if(rows.length>1) detail.push(relationText(row,ja));
        if(row.instances.length) detail.push(`${ja?"対象：":"Instances: "}${row.instances.join(ja?"、":", ")}`);
      }
      if(canvasSection) detail.push(section.condition);
    }
  };
  append(canvasRows,true);
  if(canvasRows.length && formalRows.length) detail.push("");
  append(formalRows,false);
  if(canvasRows.length) detail.push("",ja
    ?"通常選択も、同じ当たり方で両方が候補になると順序が変わります（縮尺・クリック位置による）。"
    :"Normal selection order can also change for the same hit category (depends on zoom and click position).");
  detail.push("",ja?"確認済み：このソースの実体・保存依存、Canvas・正式出力。他ファイルからの実体は未確認です。"
    :"Checked: this Source’s instances and saved dependencies, Canvas and formal outputs. Other importing files not checked.");
  return {message,detail:detail.join("\n")};
};
