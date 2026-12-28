import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { registeredCanvasCases } from "../../test/registeredCanvasCases";
import { runtimeElementPublicationContracts, isDerivedPointKeyForGeometryCategory, isKnownDerivedPointKey, type PointAnchorGeometryCategory } from "@nuinuicad/nui-language";
import { CANVAS_AUXILIARY_HIT_ORDER, type CanvasIdentityKind } from "./canvasDrawOrder";
import { hitTestCanvasGeometryAll, type CanvasGeometryHitCandidate, type CanvasGeometryHitPart, type CanvasGeometryHitReceipt, type LineMeasurementHitReceipt } from "./DrawingCanvasHitTest";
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
  status: "verify" | "pending-witness" | "not-applicable" | "known-separate-work";
  reason: string;
  stage?: Stage;
  issue?: number;
  witness?: keyof typeof witnesses;
};
type Row = Record<Operation, Cell>;
const witnesses = {
  hitFacts: ["src/components/DrawingCanvasHitTest.test.ts", "keeps the winning identity, part, measured distance and rank independently of screen distance"],
  strokeFacts: ["src/components/DrawingCanvasHitTest.test.ts", "preserves real projected stroke identities for arc, Bezier, offset, join and polyline"],
  intermediateFacts: ["src/model/referencePickCandidates.test.ts", "#2951 keeps coincident authored Bezier start and intermediate option identities distinct"],
  radiusFacts: ["src/components/canvasInteractionHitTest.test.ts", "retains precise point/handle roles, squared distance and reverse presentation order in one visit"],
  containmentFacts: ["src/components/DrawingCanvasHitTest.test.ts", "distinguishes actual text/image containment and the particular mirror path hit"],
  hit: ["src/components/DrawingCanvasHitTest.test.ts", "returns frontmost categories first, later items first, and deduplicates by element id"],
  text: ["src/components/DrawingCanvasHitTest.test.ts", "hits the rotated text block, not its axis-aligned bounding box"],
  polyline: ["src/components/DrawingCanvasHitTest.test.ts", "selects the whole polyline when any non-zero segment is hit"],
  curve: ["src/components/DrawingCanvas.test.ts", "selects a visible Bezier curve within the curve hit distance"],
  image: ["src/components/DrawingCanvas.test.ts", "selects an image inside its transformed screen corners"],
  fillPick: ["src/vscode/VSCodeDrawingCanvas.test.tsx", "#2763 offers only the painted current figure for whole-reference Pick"],
  pickReceipt: ["src/model/referencePickHitTest.test.ts", "retains the winning factual hit and exact fill proof after typed eligibility filtering"],
  pickPaintRequest: ["src/vscode/VSCodeReferencePickOverlay.test.tsx", "does not revive a painted fill proof under a replacement Pick request"],
  constReveal: ["test/immutableGeometryRevealRust.integration.test.ts", "#3041 uses exact authored immutable snapshots"],
  constRevealHost: ["vscode-extension/src/extensionMutation.test.ts", "#3041 saved external alias path"],
  mirrorModifierHover: ["src/components/DrawingCanvas.test.ts", "#2951 modifier clicks and Hover retain the actual navigation-only mirror identity"],
  explicitPointPresentation: ["src/components/DrawingCanvas.test.ts", "#2951 hidden ordinary markers hover and select only through the enabled explicit draggable presentation"],
  explicitPointOverlap: ["src/components/DrawingCanvas.test.ts", "#2401 resolves mixed overlap and consumes only a current exact choice"],
  handleModifier: ["src/components/DrawingCanvas.test.ts", "#2951 modifier clicks on a proved Bezier control select its owning curve and preserve the exact control role"],
  anonymousPick: ["src/model/referencePickCandidates.test.ts", "selects anonymous styled geometry on Canvas without exposing a reference"],
  readonlyBody: ["src/components/DrawingCanvas.test.ts", "#2951 a read-only presented body retains its identity for normal selection and Hover"],
  revealApplied: ["src/vscode/VSCodeApp.revealViewport.test.tsx", "#2951 applies resolved derived geometry owners without any pointer hit and refuses stale requests"],
  revealDerived: ["src/dsl/dslCanvasRevealRuntime.test.ts", "#2951 reveals the exact owner of an arc center or Bezier intermediate without requiring a hit"],
  mirror: ["src/components/DrawingCanvas.test.ts", "#2558 selects the same display-only owner from either disconnected mirror stroke"],
  mirrorOverlap: ["src/components/DrawingCanvas.test.ts", "#2558 reuses normal overlapping line choices and refuses zero-width and hidden mirrors"],
  mirrorReveal: ["vscode-extension/src/extensionMutation.test.ts", "#2611 nested Module reveal"],
  mirrorHost: ["vscode-extension/src/extensionMutation.test.ts", "#2558 real Canvas mirror click reaches registered F12"],
  hiddenPointDrag: ["src/vscode/VSCodeDrawingCanvas.test.tsx", "#2401 hidden ordinary points admit only the eligible root drag"],
  hiddenPointGesture: ["src/components/DrawingCanvas.test.ts", "#2401 drags a proved point with ordinary point display off"],
  unnamedHover: ["src/components/DrawingCanvas.test.ts", "shows one named hover behind an unnamed front hit"],
  hiddenReveal: ["src/vscode/canvasRevealHiddenLayers.test.ts", "finds one sufficient owner and input combination without un-hiding anything"],
  fill: ["src/components/canvasFillPresentation.test.ts", "keeps ordinary interior hit opt-in, projected, deduplicated and ordered"],
  overlap: ["src/components/DrawingCanvas.test.ts", "distinguishes coincident same-name points without changing overlap selection"],
  overlapRowProof: ["src/components/canvasOverlapIdentity.test.ts", "binds a row to its runtime owner and precise handle role, not its label, path or index"],
  overlapHandle: ["src/components/CanvasCandidateMenus.test.tsx", "emits the exact handle identity for same-owner overlap rows"],
  modifier: ["src/components/DrawingCanvas.test.ts", "keeps Shift overlap previews additive and based on the saved session baseline"],
  membership: ["src/commands/selectionCommands.canvasSession.test.ts", "plans ordinary and generated pointer membership from an explicit presentation without changing selection"],
  fillFrame: ["src/components/DrawingCanvasHitTest.test.ts", "derives the non-fill hit fact from the same frame before identity deduplication"],
  hover: ["src/components/DrawingCanvas.test.ts", "shows a passive front-to-back popup for multiple named hover hits"],
  hoverFrame: ["src/components/DrawingCanvas.test.ts", "retires old hover requests without consuming a newer evaluation's pointer"],
  hoverPresentation: ["src/components/DrawingCanvas.test.ts", "invalidates a painted hover when layers, viewport or mode change"],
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
const na = (reason: string,witness?:keyof typeof witnesses): Cell => ({ status: "not-applicable", reason,...(witness?{witness}:{}) });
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
const body = (reason:string, pick:Cell, hitWitness:keyof typeof witnesses):Row => ({
  hit:verify(2,reason,hitWitness),
  selection:verify(3,"Ordinary identity, only if current and selectable.","samePosition"),
  modifierSelection:verify(3,"Apply the selection mode to the original selected identity with presentation-scoped membership.","membership"),
  overlap:verify(4,"A distinct runtime ID gets its own row and confirmation identity; keep actual hit order.","overlapRowProof"),
  hover:verify(5,"Use the present named hit identity without committing selection; old frame callbacks cannot consume the current pointer.","hoverFrame"),
  pick,
  reveal:verify(7,"Use resolved identity and visibility; no pointer hit required.","revealApplied")
});
const pathPick=()=>verify(6,"Body and supported property/endpoint choices remain distinct; eligibility is separate.","geometryPick");
const presentationPick=na("Text/image presentation is not an ordinary typed point/line/path Pick candidate.");
const computedRows = {
  point:body("Point marker screen-radius hit.",verify(6,"Direct and derived point options have their own anchors.","pointPick"),"hitFacts"),
  line:body("Finite stroke hit and paint rank.",pathPick(),"hitFacts"),
  arcLine:body("Rendered arc samples and paint rank.",pathPick(),"strokeFacts"),
  bezierCurve:body("Rendered curve samples and paint rank; handles are separate.",pathPick(),"curve"),
  offsetLine:body("Rendered path segments and paint rank.",pathPick(),"strokeFacts"),
  joinedPath:body("Rendered joined segments and paint rank.",pathPick(),"strokeFacts"),
  polyline:body("Any non-zero segment hits the one drawable.",pathPick(),"polyline"),
  text:body("Rotated logical text bounds.",presentationPick,"text"),
  image:body("Rendered image quadrilateral.",presentationPick,"image")
} satisfies Record<ComputedGeometry["kind"], Row> & Record<CanvasIdentityKind, Row>;

const directOnly = (reason:string):Row => ({
  hit:na(reason),
  selection:verify(3,"Explicit selection of a renderable aggregate only.","container"),
  modifierSelection:verify(3,"Apply only to a proved selectable identity, not a synthetic child hit.","container"),
  overlap:na(reason),hover:na(reason),pick:na(reason),
  reveal:verify(7,"Resolved aggregate identity can be selected without a hit.","reveal")
});
const noTarget=(reason:string):Row=>Object.fromEntries(operations.map(operation=>[operation,na(reason)])) as Row;
// The independent extra-role census covers runtime publication alternatives,
// authored derived-point families, explicit presentation and interaction
// states. A row disappearing from the table must fail, not shrink the universe.
const extraTargetNames=[
  "container","mutation","mirrorPreview","fillOnly","derivedEndpoint","derivedCenter","derivedIntermediate",
  "bezierHandle","generated","readonlyOrdinary","readonlyPointOverlap","hiddenLayer","ordinaryPointDisplayOff",
  "anonymousHover","calculationOnly","stale"
] as const;
type ExtraTarget=typeof extraTargetNames[number];
const extraRows={
  container:directOnly("Containers do not introduce their own pointer-hit geometry."),
  mutation:noTarget("A mutation is not a separately selectable drawable."),
  mirrorPreview:{
    hit:verify(2,"Navigation-only mirror preview path identity; not an ordinary authored line.","containmentFacts"),
    selection:verify(3,"Navigation selection cannot start an ordinary geometry drag.","mirror"),
    modifierSelection:verify(3,"Preserve navigation selection restrictions and additive/toggle mode.","mirrorModifierHover"),
    overlap:verify(4,"Mirror navigation has its own identity.","mirrorOverlap"),
    hover:verify(5,"Named mirror navigation in an overlap is not an ordinary source line; a lone mirror label still obeys Geometry Names.","mirrorModifierHover"),
    pick:na("Mirror preview is not a typed Pick geometry operand."),
    reveal:verify(7,"Apply only the exact same-document mirror owner; ambiguous or external commands cannot change this Canvas.","mirrorReveal")
  },
  fillOnly:{
    hit:verify(2,"Use actual eligible painted interior and paint rank.","fill"),
    selection:verify(3,"Short click can select; same-frame non-fill evidence keeps the existing rectangle gesture.","fillFrame"),
    modifierSelection:verify(3,"Apply only after confirming the fill click.","fill"),
    overlap:verify(4,"Keep actual fill hit ordering and deduplicate the same drawable.","fill"),
    hover:verify(5,"Visibility/paint and viewport changes retire both the pending and painted identity.","hoverPresentation"),
    pick:verify(6,"Only eligible typed geometry from actual painted hits; proof retires with its Pick request.","pickPaintRequest"),
    reveal:na("Fill pixels are not a separate resolved Source identity.")
  },
  derivedEndpoint:{
    ...noTarget("Derived endpoint is not an ordinary authored point body."),
    hit:verify(2,"Point overlay anchor, not the owning path's arbitrary hit.","pointPick"),
    overlap:verify(4,"Same coordinate does not collapse distinct endpoints.","pointPick"),
    pick:verify(6,"Retain endpoint-specific typed candidate or numeric anchor.","numericPick"),
    reveal:verify(7,"The resolved endpoint uses its proved owning drawable.","reveal")
  },
  derivedCenter:{
    ...noTarget("An arc center is not an ordinary authored point body."),
    hit:verify(2,"Use the explicit center point overlay anchor.","pointPick"),
    overlap:verify(4,"Coincident centers and authored points retain distinct option identity.","pointPick"),
    pick:verify(6,"The arc center is an independent typed point option.","pointPick"),
    reveal:verify(7,"A proved center reference reveals the actual owning arc without a pointer.","revealDerived")
  },
  derivedIntermediate:{
    ...noTarget("A Bézier intermediate point is a derived slot, not an ordinary authored point body."),
    hit:verify(2,"Keep the authored intermediate point and coincident start as distinct exact anchors.","intermediateFacts"),
    overlap:verify(4,"Preserve distinct numeric intermediate and endpoint options at the same position.","intermediateFacts"),
    pick:verify(6,"Only resolved numeric intermediate slots qualify; their IDs cannot collapse onto a coincident endpoint.","intermediateFacts"),
    reveal:verify(7,"A proved intermediate property reference reveals its exact owning curve.","revealDerived")
  },
  bezierHandle:{
    ...noTarget("A Bézier control grip is not a separate ordinary geometry."),
    hit:verify(2,"Grip distance and exact role; do not use curve/body hit alone.","radiusFacts"),
    selection:verify(3,"An existing editable handle may start its own drag.","handles"),
    modifierSelection:verify(3,"A proved handle selects its owning curve with the existing selection mode and control role.","handleModifier"),
    overlap:verify(4,"Keep distinct intermediate and coincident control roles.","handles"),
    hover:na("Ordinary named Hover hits the owning geometry, not an independent control grip.")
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
  readonlyOrdinary:body("Readonly geometry is still an ordinary visual hit.",pathPick(),"readonlyBody"),
  readonlyPointOverlap:{
    ...noTarget("An overlap is not a new drawing element; its actual candidate rows already own hit identity."),
    selection:separate(2912,"An overlapping readonly Module point must not suppress selection of an editable point."),
    overlap:separate(2912,"Readonly-point overlap candidate admission is tracked independently.")
  },
  hiddenLayer:{
    ...noTarget("Layer-hidden geometry cannot enter ordinary current hits or selection."),
    reveal:verify(7,"Apply the existing hidden-layer Reveal policy, not a visible pointer hit.","hiddenReveal")
  },
  ordinaryPointDisplayOff:{
    ...noTarget("A suppressed point marker is not an ordinary visual hit."),
    hit:verify(2,"An explicitly eligible draggable point uses its own temporarily enabled overlay.","hiddenPointDrag"),
    selection:verify(3,"A proved point can start the existing explicit drag even with normal point display off.","hiddenPointGesture"),
    modifierSelection:verify(3,"Preserve explicit draggable admission for modified clicks, never admit hidden ordinary points solely by coordinate.","explicitPointPresentation"),
    overlap:verify(4,"Keep proved draggable points and control candidates distinct on overlap.","explicitPointOverlap"),
    hover:verify(5,"Only an admitted temporary draggable point enters Hover; turning off the presentation immediately retires it.","explicitPointPresentation"),
    pick:verify(6,"Permitted temporary Pick point uses explicit candidate eligibility.","pointPick"),
    reveal:verify(7,"Keep the existing point visibility and temporary Reveal policy.","reveal")
  },
  anonymousHover:{
    ...body("An unnamed drawable still has a runtime hit identity.",
      na("An anonymous visual hit has no authored typed reference.","anonymousPick"),"hit"),
    hover:na("Ordinary name-hover intentionally omits unnamed geometry while keeping named hits behind it.","unnamedHover")
  },
  calculationOnly:{
    ...noTarget("Calculation-only geometry is never an ordinary Canvas hit."),
    reveal:verify(7,"Existing temporary const Reveal uses exact authored immutable snapshots.","constRevealHost")
  },
  stale:{
    ...noTarget("Retired or unproved identity is not a current target."),
    selection:verify(3,"Apply the existing explicit stale-copy presentation policy only where allowed.","generation"),
    hover:verify(5,"Retire old hover on a replacement frame.","generation")
  }
} satisfies Record<ExtraTarget,Row>;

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
const geometryHitPartKinds={
  pointMarker:"Measured point radius",stroke:"Measured projected stroke",mirrorPreview:"Exact navigation preview path",
  fillInterior:"Painted containment",textBounds:"Logical rotated text containment",imageBounds:"Transformed image containment"
} satisfies Record<CanvasGeometryHitPart["kind"],string>;
const geometryHitReceiptFields={
  ...hitFields,part:"Factual hit part and metric",order:"Established winning hit sequence",paintRank:"Optional actual paint rank",
  paintedFillReceipt:"Current painted containment proof on the winning fill hit only"
} satisfies Record<keyof CanvasGeometryHitReceipt,string>;
const measurementParts={stroke:"Length",start:"Start angle",end:"End angle"} satisfies Record<LineMeasurementHitReceipt["part"],string>;
const generatedFields={
  generatedElementId:"Runtime occurrence",templateElementId:"Authoring template",elementType:"Template type",
  occurrencePath:"Exact nested iteration route",ordinal:"Canonical occurrence index",frame:"Evaluation lifetime",
  visibilityToken:"Presentation lifetime"
} satisfies Record<keyof GeneratedCanvasSelection,string>;
const existingOperationOwners=[
  {file:"src/components/DrawingCanvas.tsx",tokens:["hitTestCanvasGeometryFrame","hitFrameAt","hitCandidatesAt","identityCandidatesForHits","selectionModeFor","openOverlapSession"],
    role:"Normal, modifier, overlap and Hover share factual geometry projection; fill-only gesture tests reuse the same frame."},
  {file:"src/components/DrawingCanvas.tsx",tokens:["hoverAuthority","committedHoverAuthorityRef","retireHoverRequest","scheduleHoverAt"],
    role:"One committed factual frame owns the hover request, and layout retirement prevents a stale callback or label."},
  {file:"src/components/DrawingCanvas.tsx",tokens:["canvasOverlapCandidateAt","sameOrderedCanvasOverlapCandidates","canvasOverlapOptionDomId"],
    role:"Visible ordinary row identity is checked against the same session on confirmation; keyboard focus and ordering share its semantic key."},
  {file:"src/components/CanvasCandidateMenus.tsx",tokens:["canvasOverlapRowIdentity","canvasOverlapRowId"],
    role:"Owner labels describe but do not authorize the same exact row."},
  {file:"src/commands/selectionCommands.ts",tokens:["canvasSelectionForTarget","updateOrderedSelectionMembers","previewCanvasSelection","selectCanvasElement"],
    role:"Pointer and overlap apply the same explicit membership plan; generated and ordinary primary policy remains distinct."},
  {file:"src/commands/canvasRectangleSelectionCommands.ts",tokens:["updateOrderedSelectionMembers","canvasRectangleSelectionForMembers"],
    role:"Rectangle membership uses the same identity operation and preserves its own requested ordering and primary policy."},
  {file:"src/components/DrawingCanvas.tsx",tokens:["hitTestLineMeasurementCandidates","hitTestLineCandidates","hitTestPointPickCandidates","hitTestBezierHandles"],
    role:"Measurement line, numeric reference, point target and control handle use dedicated existing geometric queries; compare only identical facts."},
  {file:"src/vscode/VSCodeReferencePickOverlay.tsx",tokens:["hitTestCanvasGeometryReceipts","paintedPickAuthority","filterReferencePickGeometryHits","hitTestReferencePickPoints"],
    role:"Registered Reference Pick filters factual body hits and retains the winning painted-interior proof for the active request."},
  {file:"src/model/referencePickHitTest.ts",tokens:["filterReferencePickGeometryHits","hitTestPointPickCandidates"],
    role:"Body hit rank is retained; point/numeric anchor identities have a distinct path."},
  {file:"src/geometry/canvasSelectionEligibility.ts",tokens:["canvasPresentationEligibleElementIds","groupCanvasGeometry","moduleInstanceCanvasGeometry"],
    role:"Explicit selection of renderable aggregate identities is not a pointer hit."},
  {file:"src/dsl/dslCanvasRevealRuntime.ts",tokens:["projectDslRevealRuntimeTarget"],
    role:"Source Reveal projects a proved runtime identity; no ordinary hit prerequisite."}
] as const;
const selectionSubjects={
  elements:"Ordinary identities; count/selection lifetime belongs to Canvas.",
  binding:"Typed Source binding, not a Canvas physical hit.",
  canvas:"Mixed ordered ordinary/generated members, not an ordinary singleton.",
  generated:"Exact generated occurrence and visibility token.",
  range:"Exact logical container membership subject, never ordinary element selection."
} satisfies Record<CadSelectionSubject["kind"],string>;
const selectionMembers={ordinary:"Authored/materialized drawable identity",generated:"Occurrence path and token"} satisfies Record<CanvasSelectionMember["kind"],string>;
const selectionModes={replace:"Unmodified short click",add:"Shift",toggle:"Ctrl/Cmd",range:"Explicit range command, not a Canvas Shift short click"} satisfies Record<CanvasSelectionMode,string>;
const pickOptions={geometry:"Eligible body hits",point:"Separate point overlay anchor",numericProperty:"Body or semantic point subgeometry"} satisfies Record<ReferencePickCandidateOption["kind"],string>;
const numericSubgeometry={body:"Geometry body",point:"Derived semantic point"} satisfies Record<ReferencePickNumericSubgeometry["kind"],string>;
const pointAnchors={reference:"Direct point",derived:"Owner + pointKey",coordinate:"Inline literal, not an independent drawable",geometryValue:"Immutable occurrence, not an ordinary drawable"} satisfies Record<PointAnchor["mode"],string>;
const derivedKeys=["start","end","center","intermediate:Slot"] as const;
const derivedKeyCategories={
  point:[],line:["start","end"],path:["start","end"],curve:["start","end","intermediate:Slot"],
  arc:["start","end","center"],text:[],image:[]
} as const satisfies Record<PointAnchorGeometryCategory,readonly typeof derivedKeys[number][]>;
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
          cell.status==="pending-witness"&&!cell.stage ||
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
    assertKeys("auxiliary and presentation role",extraRows,extraTargetNames);
    expect(Object.values(geometryHitPartKinds).every(Boolean)).toBe(true);
    expect(Object.values(geometryHitReceiptFields).every(Boolean)).toBe(true);
    expect(Object.values(measurementParts).every(Boolean)).toBe(true);
    const rows={...computedRows,...extraRows};
    validate(rows);
    expect(Object.values(rows).flatMap(row=>Object.values(row)).filter(cell=>cell.status==="pending-witness")).toEqual([]);
    for(const [category,keys] of Object.entries(derivedKeyCategories)){
      for(const key of derivedKeys)expect(isDerivedPointKeyForGeometryCategory(category as PointAnchorGeometryCategory,key))
        .toBe((keys as readonly string[]).includes(key));
    }
    expect(isKnownDerivedPointKey("intermediate:")).toBe(false);
    expect(isKnownDerivedPointKey("unknown")).toBe(false);
  });

  it("requires each classification and preserves named existing verification entry points",()=>{
    for (const [file,needle] of Object.values(witnesses))expect(readFileSync(file,"utf8"),file).toContain(needle);
    // Existing real Rust/registered Host witnesses are registered through
    // this production test inventory, not by a second synthetic hit engine.
    const registered=registeredCanvasCases.map(row=>row.name);
    const required=["#2970 namespace overlap owners","#2053 ordinary overlap","#2053 generated overlap"];
    for(const name of required)expect(registered.filter(actual=>actual===name)).toHaveLength(1);
    for(const owner of existingOperationOwners){
      const source=readFileSync(owner.file,"utf8");
      expect(owner.role.trim()).not.toBe("");
      for(const token of owner.tokens)expect(source,owner.file).toContain(token);
    }
    const registrationSource=readFileSync("vscode-extension/src/extension.test.ts","utf8");
    expect(registrationSource).toContain("it.each(registeredCanvasCases)");
    for(const axis of [immutableGeometryKinds,hitFields,generatedFields,selectionSubjects,selectionMembers,selectionModes,pickOptions,numericSubgeometry,pointAnchors,handleRoles,overlapFields])
      expect(Object.values(axis).every(reason=>reason.trim())).toBe(true);
    const missing={...computedRows} as Partial<typeof computedRows>;
    delete missing.point;
    expect(()=>assertKeys("computed kind",missing,CANVAS_AUXILIARY_HIT_ORDER)).toThrow("Unclassified");
    expect(()=>assertKeys("computed kind",{...computedRows,unknown:{}},CANVAS_AUXILIARY_HIT_ORDER)).toThrow("Unclassified");
    const missingRole={...extraRows} as Partial<typeof extraRows>;
    delete missingRole.calculationOnly;
    expect(()=>assertKeys("auxiliary role",missingRole,extraTargetNames)).toThrow("Unclassified");
    expect(()=>assertKeys("auxiliary role",{...extraRows,unknown:{}},extraTargetNames)).toThrow("Unclassified");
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
    // Deliberately reverse input array order from the authored paint rank:
    // a fallback to the auxiliary array order must fail this oracle.
    const layers=[{line:line("instance-B:rail"),start:{x:0,y:30},end:{x:100,y:30}},
      {line:line("instance-A:rail"),start:{x:0,y:30},end:{x:100,y:30}}];
    const shown={screen:{x:50,y:30},lines:layers,points:[],paintRank:new Map([["instance-A:rail",0],["instance-B:rail",1]])};
    const hits=hitTestCanvasGeometryAll(shown);
    expect(hits.map(hit=>[hit.elementId,hit.name])).toEqual([["instance-B:rail","Rail"],["instance-A:rail","Rail"]]);
    const allowed:ReferencePickCandidate[]=[{elementId:"instance-A:rail",actualGeometryInterface:"path",
      options:[{kind:"geometry",label:"Rail",reference:{base:"A::Rail"}}]}];
    expect(filterReferencePickGeometryHits(hits,allowed).map(hit=>hit.elementId)).toEqual(["instance-A:rail"]);
    expect(hitTestCanvasGeometryAll({...shown,paintRank:new Map([["instance-A:rail",1],["instance-B:rail",0]])})
      .map(hit=>hit.elementId)).toEqual(["instance-A:rail","instance-B:rail"]);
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
