import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { registeredCanvasCases } from "../../test/registeredCanvasCases";
import { runtimeElementPublicationContracts } from "@nuinuicad/nui-language";
import { CANVAS_AUXILIARY_HIT_ORDER, type CanvasIdentityKind } from "./canvasDrawOrder";
import { hitTestCanvasGeometryAll, type CanvasGeometryHitCandidate } from "./DrawingCanvasHitTest";
import type { CadElement, ComputedGeometry, ComputedGeometryValue, ComputedLine, ComputedPoint, PointAnchor } from "../types/geometry";
import type { GeneratedCanvasSelection } from "../model/generatedCanvasSelection";
import type { CanvasSelectionMode } from "../commands/selectionCommands";
import type { CanvasSelectionMember, CadSelectionSubject } from "../state/cadUiStore";
import type { CanvasIdentityCandidate, BezierHandleOverlay } from "./DrawingCanvasTypes";
import type { ReferencePickCandidate, ReferencePickCandidateOption, ReferencePickNumericSubgeometry } from "../model/referencePickCandidates";
import { filterReferencePickGeometryHits, hitTestReferencePickPoints } from "../model/referencePickHitTest";

/**
 * #2951 Stage 1. This is a test-owned coverage inventory, not a second
 * geometry/selection policy. The status says what the later commonization
 * must verify; an existing witness is not blanket coverage of every mode.
 */
const operations = ["hit", "selection", "modifierSelection", "overlap", "hover", "pick", "reveal"] as const;
type Operation = typeof operations[number];
type Stage = 2 | 3 | 4 | 5 | 6 | 7;
type Cell = {
  status: "verify" | "not-applicable" | "known-separate-work";
  reason: string;
  stage?: Stage;
  issue?: number;
  witness?: keyof typeof witnesses;
};
type Row = Record<Operation, Cell>;
const witnesses = {
  hit: ["src/components/DrawingCanvasHitTest.test.ts", "returns frontmost categories first, later items first, and deduplicates by element id"],
  text: ["src/components/DrawingCanvasHitTest.test.ts", "hits the rotated text block, not its axis-aligned bounding box"],
  fill: ["src/components/canvasFillPresentation.test.ts", "keeps ordinary interior hit opt-in, projected, deduplicated and ordered"],
  overlap: ["src/components/DrawingCanvas.test.ts", "distinguishes coincident same-name points without changing overlap selection"],
  modifier: ["src/components/DrawingCanvas.test.ts", "keeps Shift overlap previews additive and based on the saved session baseline"],
  hover: ["src/components/DrawingCanvas.test.ts", "shows a passive front-to-back popup for multiple named hover hits"],
  pointPick: ["src/model/referencePickHitTest.test.ts", "preserves direct and derived point references at the same coordinate"],
  geometryPick: ["src/model/referencePickHitTest.test.ts", "preserves Canvas geometry-hit ranking while removing non-candidates"],
  numericPick: ["src/model/referencePickHitTest.test.ts", "keeps coincident numeric semantic points distinct"],
  handles: ["src/components/canvasInteractionHitTest.test.ts", "retains the distinct identities of coincident handles on the same curve"],
  visible: ["src/geometry/canvasSelectionEligibility.test.ts", "filters hidden layer drawables and empty group or Module aggregates"],
  container: ["src/geometry/canvasSelectionEligibility.test.ts", "adds a qualifying concrete Module instance while keeping it out of base presentation eligibility"],
  generated: ["src/vscode/VSCodeDrawingCanvas.selectionStability.test.tsx", "adds and toggles a generated hit through normal Canvas pointer gestures"],
  generation: ["src/vscode/VSCodeDrawingCanvas.selectionStability.test.tsx", "does not restore an old baseline across a document epoch"],
  reveal: ["vscode-extension/src/namespaceCanvasHost.test.ts", "#2947 registered four operations share the same saved and generated fixture"],
  samePosition: ["src/components/DrawingCanvas.test.ts", "#2951 same-position hover and overlap retain the same distinct identities"],
} as const;
const verify = (stage: Stage, reason: string, witness?: keyof typeof witnesses): Cell => ({
  status: "verify", stage, reason, ...(witness ? { witness } : {})
});
const na = (reason: string): Cell => ({ status: "not-applicable", reason });
const separate = (issue: number, reason: string): Cell => ({ status: "known-separate-work", issue, reason });

// The actual publication universe must stay exhaustive independently of
// hits observed in fixtures; containers/mutations are not implicit drawables.
const elementRoutes = {
  group:"container",conditionalGroup:"container",forGroup:"container",moduleInstance:"container",
  freePoint:"drawable",materializedPoint:"drawable",offsetPoint:"drawable",polarOffsetPoint:"drawable",
  divisionPoint:"drawable",lineDivisionPoint:"drawable",intersectionPoint:"drawable",lineTangentOffsetPoint:"drawable",
  bezierExtremePoint:"drawable",bezierBulgePoint:"drawable",
  line:"drawable",angleLengthLine:"drawable",commonTangentLine:"drawable",materializedLine:"drawable",
  arcLine:"drawable",threePointArcLine:"drawable",cornerRadiusArcLine:"drawable",bezierCurve:"drawable",
  polyline:"drawable",offsetLine:"drawable",joinedPath:"drawable",materializedPath:"drawable",splitLine:"drawable",copyLine:"drawable",
  edge:"mutation",extendTrim:"mutation",move:"mutation",symmetricMove:"mutation",pathReverse:"mutation",
  symmetricCopyLine:"mirror-preview",image:"drawable",text:"drawable"
} as const satisfies Record<CadElement["type"], "drawable" | "container" | "mutation" | "mirror-preview">;
const body = (reason:string, pick:Cell, hitWitness:keyof typeof witnesses="hit"):Row => ({
  hit:verify(2,reason,hitWitness),
  selection:verify(3,"Ordinary identity, only if current and selectable.","samePosition"),
  modifierSelection:verify(3,"Apply the selection mode to the original selected identity.","modifier"),
  overlap:verify(4,"A distinct runtime ID gets its own row; keep actual hit order.","overlap"),
  hover:verify(5,"Use the present hit identity without committing selection.","hover"),
  pick,
  reveal:verify(7,"Use resolved identity and visibility; no pointer hit required.","reveal")
});
const pathPick=()=>verify(6,"Body and supported property/endpoint choices remain distinct; eligibility is separate.","geometryPick");
const presentationPick=na("Text/image presentation is not an ordinary typed point/line/path Pick candidate.");
const computedRows = {
  point:body("Point marker screen-radius hit.",verify(6,"Direct and derived point options have their own anchors.","pointPick")),
  line:body("Finite stroke hit and paint rank.",pathPick()),
  arcLine:body("Rendered arc samples and paint rank.",pathPick()),
  bezierCurve:body("Rendered curve samples and paint rank; handles are separate.",pathPick()),
  offsetLine:body("Rendered path segments and paint rank.",pathPick()),
  joinedPath:body("Rendered joined segments and paint rank.",pathPick()),
  polyline:body("Any non-zero segment hits the one drawable.",pathPick()),
  text:body("Rotated logical text bounds.",presentationPick,"text"),
  image:body("Rendered image quadrilateral.",presentationPick)
} satisfies Record<ComputedGeometry["kind"], Row> & Record<CanvasIdentityKind, Row>;

const directOnly = (reason:string):Row => ({
  hit:na(reason),
  selection:verify(3,"Explicit selection of a renderable aggregate only.","container"),
  modifierSelection:verify(3,"Apply only to a proved selectable identity, not a synthetic child hit.","container"),
  overlap:na(reason),hover:na(reason),pick:na(reason),
  reveal:verify(7,"Resolved aggregate identity can be selected without a hit.","reveal")
});
const noTarget=(reason:string):Row=>Object.fromEntries(operations.map(operation=>[operation,na(reason)])) as Row;
const extraRows={
  container:directOnly("Containers do not introduce their own pointer-hit geometry."),
  mutation:noTarget("A mutation is not a separately selectable drawable."),
  mirrorPreview:{
    hit:verify(2,"Navigation-only mirror preview path identity; not an ordinary authored line.","hit"),
    selection:verify(3,"Navigation selection cannot start an ordinary geometry drag.","visible"),
    modifierSelection:verify(3,"Preserve navigation selection restrictions.","visible"),
    overlap:verify(4,"Mirror navigation has its own identity.","overlap"),
    hover:verify(5,"Mirror navigation may be identified without pretending it is an ordinary source line.","hover"),
    pick:na("Mirror preview is not a typed Pick geometry operand."),
    reveal:verify(7,"When Source resolution is proved, apply the existing navigation identity; #2611 owns Source resolution.","reveal")
  },
  fillOnly:{
    hit:verify(2,"Use actual eligible painted interior and paint rank.","fill"),
    selection:verify(3,"Short click can select; drag starts the existing rectangle gesture.","fill"),
    modifierSelection:verify(3,"Apply only after confirming the fill click.","fill"),
    overlap:verify(4,"Keep actual fill hit ordering and deduplicate the same drawable.","fill"),
    hover:verify(5,"Visibility/paint changes retire the fill identity.","hover"),
    pick:verify(6,"Only eligible typed geometry from the actual fill hit set.","fill"),
    reveal:na("Fill pixels are not a separate resolved Source identity.")
  },
  derivedEndpoint:{
    ...noTarget("Derived endpoint is not an ordinary authored point body."),
    hit:verify(2,"Point overlay anchor, not the owning path's arbitrary hit.","pointPick"),
    overlap:verify(4,"Same coordinate does not collapse distinct endpoints.","pointPick"),
    pick:verify(6,"Retain endpoint-specific typed candidate or numeric anchor.","numericPick"),
    reveal:verify(7,"The resolved endpoint uses its proved owning drawable.","reveal")
  },
  bezierHandle:{
    ...noTarget("A Bézier control grip is not a separate ordinary geometry."),
    hit:verify(2,"Grip distance and exact role; do not use curve/body hit alone.","handles"),
    selection:verify(3,"An existing editable handle may start its own drag.","handles"),
    overlap:verify(4,"Keep distinct intermediate and coincident control roles.","handles"),
    hover:verify(5,"Retire grip hover when handle eligibility changes.","generation")
  },
  generated:{
    hit:verify(2,"Hit the actual generated occurrence, not its same-named template.","generated"),
    selection:verify(3,"Use its current visibility token and read-only occurrence.","generated"),
    modifierSelection:verify(3,"Generated and ordinary member sets keep distinct identities.","generated"),
    overlap:verify(4,"Each occurrence keeps its own row and owner path.","overlap"),
    hover:verify(5,"Retire on replacement frame and visibility change.","generation"),
    pick:verify(6,"Typed candidates identify the exact generated occurrence.","geometryPick"),
    reveal:verify(7,"Resolve the exact occurrence, not a frontmost geometric decoy.","reveal")
  },
  readonlyOrdinary:body("Readonly geometry is still an ordinary visual hit.",pathPick()),
  readonlyPointOverlap:{
    ...noTarget("An overlap is not a new drawing element; its actual candidate rows already own hit identity."),
    selection:separate(2912,"An overlapping readonly Module point must not suppress selection of an editable point."),
    overlap:separate(2912,"Readonly-point overlap candidate admission is tracked independently.")
  },
  hidden:{
    ...noTarget("Non-presented geometry cannot enter the ordinary current hit or selection."),
    pick:verify(6,"A permitted temporary Pick point has its own explicit eligibility.","pointPick"),
    reveal:verify(7,"Apply the existing hidden-target and temporary Reveal policy.","reveal")
  },
  calculationOnly:{
    ...noTarget("Calculation-only geometry is never an ordinary Canvas hit."),
    reveal:verify(7,"Existing temporary const Reveal is a separate presentation.","reveal")
  },
  stale:{
    ...noTarget("Retired or unproved identity is not a current target."),
    selection:verify(3,"Apply the existing explicit stale-copy presentation policy only where allowed.","generation"),
    hover:verify(5,"Retire old hover on a replacement frame.","generation")
  }
} satisfies Record<string,Row>;

// Additional typed axes ensure adding a selection mode or selector is an
// explicit decision. The textual reasons identify the existing owner and
// legitimate non-applicability, never invent a new matching rule here.
const immutableGeometryKinds={
  point:"Calculation-only point",line:"Calculation-only line",arcLine:"Calculation-only arc",
  bezierCurve:"Calculation-only curve",offsetLine:"Calculation-only offset",joinedPath:"Calculation-only joined path",
  polyline:"Calculation-only polyline"
} satisfies Record<ComputedGeometryValue["kind"],string>;
const hitFields={
  elementId:"Current runtime identity",kind:"Hit kind, not operation eligibility",name:"Display name, not identity"
} satisfies Record<keyof CanvasGeometryHitCandidate,string>;
const generatedFields={
  generatedElementId:"Runtime occurrence",templateElementId:"Authoring template",elementType:"Template type",
  occurrencePath:"Exact nested iteration route",ordinal:"Canonical occurrence index",frame:"Evaluation lifetime",
  visibilityToken:"Presentation lifetime"
} satisfies Record<keyof GeneratedCanvasSelection,string>;
const selectionSubjects={
  elements:"Ordinary identities; count/selection lifetime belongs to Canvas.",
  binding:"Typed Source binding, not a Canvas physical hit.",
  canvas:"Mixed ordered ordinary/generated members, not an ordinary singleton.",
  generated:"Exact generated occurrence and visibility token."
} satisfies Record<CadSelectionSubject["kind"],string>;
const selectionMembers={ordinary:"Authored/materialized drawable identity",generated:"Occurrence path and token"} satisfies Record<CanvasSelectionMember["kind"],string>;
const selectionModes={replace:"Unmodified short click",add:"Shift",toggle:"Ctrl/Cmd",range:"Explicit range command, not a Canvas Shift short click"} satisfies Record<CanvasSelectionMode,string>;
const pickOptions={geometry:"Eligible body hits",point:"Separate point overlay anchor",numericProperty:"Body or semantic point subgeometry"} satisfies Record<ReferencePickCandidateOption["kind"],string>;
const numericSubgeometry={body:"Geometry body",point:"Derived semantic point"} satisfies Record<ReferencePickNumericSubgeometry["kind"],string>;
const pointAnchors={reference:"Direct point",derived:"Owner + pointKey",coordinate:"Inline literal, not an independent drawable",geometryValue:"Immutable occurrence, not an ordinary drawable"} satisfies Record<PointAnchor["mode"],string>;
const handleRoles={start:"Start grip",end:"End grip",intermediateIncoming:"Intermediate incoming grip",intermediateOutgoing:"Intermediate outgoing grip"} satisfies Record<BezierHandleOverlay["role"],string>;
const overlapFields={elementId:"Exact target",bezierHandle:"Optional separate control grip",ownerPath:"Qualified name",ownerCaptions:"Definition/runtime identity captions",name:"Display name only",kind:"Hit kind",representativeScreen:"Presentation anchor only"} satisfies Record<keyof CanvasIdentityCandidate,string>;

const assertKeys=(label:string,actual:object,expected:readonly string[])=>{
  if (new Set(expected).size!==expected.length ||
      JSON.stringify(Object.keys(actual).sort())!==JSON.stringify([...expected].sort()))
    throw new Error("Unclassified or obsolete "+label);
};
const validate=(rows:Record<string,Row>)=>{
  for (const [category,row] of Object.entries(rows)) {
    assertKeys(category,row,operations);
    for (const cell of Object.values(row)) {
      if (!cell.reason.trim() || cell.status==="verify"&&(!cell.stage||!cell.witness) ||
          cell.status==="known-separate-work"&&!cell.issue) throw new Error("Unproved classification: "+category);
    }
  }
};
describe("#2951 Stage 1 Canvas target coverage ledger",()=>{
  it("covers every compiler runtime publication kind and Canvas identity kind independently of observed hits",()=>{
    assertKeys("runtime element",elementRoutes,Object.keys(runtimeElementPublicationContracts));
    for(const [kind,route] of Object.entries(elementRoutes)){
      expect(runtimeElementPublicationContracts[kind as CadElement["type"]].kind).toBe(route);
    }
    assertKeys("computed & hit identity",computedRows,CANVAS_AUXILIARY_HIT_ORDER);
    for (const contract of Object.values(runtimeElementPublicationContracts))if(contract.kind==="drawable"){
      for(const kind of contract.allowedKinds)expect(computedRows[kind]).toBeDefined();
    }
    validate({...computedRows,...extraRows});
  });

  it("requires each classification and preserves named existing verification entry points",()=>{
    for (const [file,needle] of Object.values(witnesses))expect(readFileSync(file,"utf8"),file).toContain(needle);
    // Existing real Rust/registered Host witnesses are registered through
    // this production test inventory, not by a second synthetic hit engine.
    const registered=registeredCanvasCases.map(row=>row.name);
    const required=["#2970 namespace overlap owners","#2053 ordinary overlap","#2053 generated overlap"];
    for(const name of required)expect(registered.filter(actual=>actual===name)).toHaveLength(1);
    const registrationSource=readFileSync("vscode-extension/src/extension.test.ts","utf8");
    expect(registrationSource).toContain("it.each(registeredCanvasCases)");
    for(const axis of [immutableGeometryKinds,hitFields,generatedFields,selectionSubjects,selectionMembers,selectionModes,pickOptions,numericSubgeometry,pointAnchors,handleRoles,overlapFields])
      expect(Object.values(axis).every(reason=>reason.trim())).toBe(true);
    const missing={...computedRows} as Partial<typeof computedRows>;
    delete missing.point;
    expect(()=>assertKeys("computed kind",missing,CANVAS_AUXILIARY_HIT_ORDER)).toThrow("Unclassified");
    expect(()=>assertKeys("computed kind",{...computedRows,unknown:{}},CANVAS_AUXILIARY_HIT_ORDER)).toThrow("Unclassified");
    const incomplete={...computedRows.point} as Partial<Row>;
    delete incomplete.reveal;
    expect(()=>validate({point:incomplete as Row})).toThrow("Unclassified");
    expect(()=>validate({point:{...computedRows.point,pick:{status:"verify",reason:"",stage:6}}})).toThrow("Unproved");
  });

  it("retains two same-name drawable identities in actual paint order while Pick only accepts the eligible back hit",()=>{
    const point=(id:string):ComputedPoint=>({kind:"point",elementId:id,name:"End",x:0,y:0});
    const line=(id:string):ComputedLine=>({
      kind:"line",elementId:id,name:"Rail",startPointId:null,endPointId:null,
      start:point(id+":start"),end:{...point(id+":end"),x:100},length:100,
      startAngleDeg:0,endAngleDeg:0,startTangentAngleDeg:0,endTangentAngleDeg:0
    });
    const layers=[{line:line("instance-A:rail"),start:{x:0,y:30},end:{x:100,y:30}},
      {line:line("instance-B:rail"),start:{x:0,y:30},end:{x:100,y:30}}];
    const shown={screen:{x:50,y:30},lines:layers,points:[],paintRank:new Map([["instance-A:rail",0],["instance-B:rail",1]])};
    const hits=hitTestCanvasGeometryAll(shown);
    expect(hits.map(hit=>[hit.elementId,hit.name])).toEqual([["instance-B:rail","Rail"],["instance-A:rail","Rail"]]);
    const allowed:ReferencePickCandidate[]=[{elementId:"instance-A:rail",actualGeometryInterface:"path",
      options:[{kind:"geometry",label:"Rail",reference:{base:"A::Rail"}}]}];
    expect(filterReferencePickGeometryHits(hits,allowed).map(hit=>hit.elementId)).toEqual(["instance-A:rail"]);
    expect(hitTestCanvasGeometryAll({...shown,paintRank:new Map([["instance-A:rail",0]])}).map(hit=>hit.elementId)).toEqual(["instance-A:rail"]);
    expect(hitTestCanvasGeometryAll({...shown,screen:{x:50,y:70}})).toEqual([]);
  });

  it("retains coincident authored points and distinguishes their derived endpoint options",()=>{
    const screen={x:20,y:25};
    const P=(id:string):ComputedPoint=>({kind:"point",elementId:id,name:"Tip",x:20,y:25});
    const geometryHits=hitTestCanvasGeometryAll({
      screen,lines:[],points:[{point:P("instance-A:tip"),screen},{point:P("instance-B:tip"),screen}]
    });
    expect(geometryHits.map(hit=>hit.elementId)).toEqual(["instance-B:tip","instance-A:tip"]);
    const picks:ReferencePickCandidate[]=[
      {elementId:"instance-A:tip",actualGeometryInterface:"point",options:[{kind:"point",label:"Tip",
        anchor:{mode:"reference",pointId:"instance-A:tip"},point:P("instance-A:tip"),reference:{base:"A::Tip"}}]},
      {elementId:"instance-B:rail",actualGeometryInterface:"path",options:[{kind:"point",label:"start",
        anchor:{mode:"derived",elementId:"instance-B:rail",pointKey:"start"},point:P("instance-B:rail:start"),
        reference:{base:"B::Rail",pointKey:"start"}}]}
    ];
    expect(hitTestReferencePickPoints({screen,candidates:picks,worldToScreen:p=>p})
      .map(hit=>hit.option.reference)).toEqual([{base:"B::Rail",pointKey:"start"},{base:"A::Tip"}]);
  });
});
