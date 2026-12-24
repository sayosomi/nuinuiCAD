import { proveGeneratedRuntimeStageOwnership,proveProjectedCanvasPresentation,proveRootInstancePlacement,provePublicCopyIdentity,proveRetainedRootPublicCopy,proveBuiltinEndpointCopy } from "../../test/revealCopyRuntimeOwnershipProof";
import { describe, expect, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, queryDslCanvasRevealSourceTarget, projectDslRevealRuntimeTarget,
  queryDslOutputPreviewRevealSourceTarget, queryDslSourceGeometryReferenceCopy,
  type ModuleGeometrySourceTarget, type ModuleGeometryPropertySourceTarget, type ModuleGeometryReferenceRole,
  type DslCanvasRevealSourceTarget, type DslOutputPreviewRevealSourceTarget, type DslOutputPreviewRevealRuntimeTarget,
  type DslCanvasRevealSemanticTarget, type DslCanvasRevealDegradation, type DslCanvasRevealRuntimeOmissionCause,
  type GeometryValueOccurrence
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { CadElement } from "../types/geometry";
import type { ComputedGeometry, ComputedGeometryValue } from "../geometry/evaluationTypes";
import { authoredInventory, type InventoryRole } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { proveSavedEndpointSourceAuthority,proveStaleSavedSourceAuthority } from "../../packages/nui-language/test-support/dslAuthoredGeometrySiteProof";
import { registryLedger,structuredLedger } from "../../packages/nui-language/test-support/identifierRoleLedgerRows";
import { revealCopyAuthoredRoleClasses, revealCopyDeclarationCategories as declarationCategories } from "../../packages/nui-language/test-support/revealCopyAuthoredRoleClasses";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { referencePickCandidateForSelectedElement } from "../model/referencePickCandidates";
import { canvasReferenceCopyLeavesForCandidate } from "../vscode/canvasReferenceCopy";
import type { CanvasReferenceCopyIdentity, CanvasReferenceCopyGeneratedIdentity } from "../vscode/canvasReferenceCopyProtocol";

const operations=["canvasReveal","outputReveal","sourceCopy","canvasCopy"] as const;
type Operation=typeof operations[number];
type Stage=2|3|4|5|6|7;
type Disposition=(
  |{status:"migration-needed";stage:Stage;reason:string;issue:2947}
  |{status:"not-applicable";reason:string}
  |{status:"existing-proof";reason:string;evidence:string}
)&{partialEvidence?:readonly string[]};
type Row={id:string;shape:string;operations:Record<Operation,Disposition>};
const pending=(stage:Stage,reason:string):Disposition=>({status:"migration-needed",stage,reason,issue:2947});
const na=(reason:string):Disposition=>({status:"not-applicable",reason});
const proved=(evidence:string,reason:string):Disposition=>({status:"existing-proof",reason,evidence});
const cells=(canvasReveal:Disposition,outputReveal:Disposition,sourceCopy:Disposition,canvasCopy:Disposition):Row["operations"]=>({
  canvasReveal,outputReveal,sourceCopy,canvasCopy
});
const runtimeOnly=na("Selection/runtime is not an authored Source caret position.");
const authoredOnly=na("Canvas Copy starts from a current selected runtime occurrence, not a Source caret.");
const noPrimary=na("No independent geometry or output identity. Any containing-statement fallback is classified separately.");
const retired=na("Retired Source syntax or metadata; never a new geometry/public reference.");
const sourceProof=(reason:string)=>cells(pending(2,reason+"; then Canvas presentation stage 4"),pending(5,reason+"; reuse Source identity and runtime stages 2–3"),
  pending(6,reason+"; only a legal scoped geometry spelling is copyable"),authoredOnly);
const authoredClassDisposition={
  geometryOperand:sourceProof("Concrete typed operand, whole or endpoint, resolved including list members and generated provenance"),
  geometryProperty:cells(pending(2,"Geometry owner and exact numeric property site; Reveal uses the proved base geometry"),
    pending(5,"Property site resolves the base geometry, then exact output placement"),na("Numeric geometry-property expression is not a Source geometry reference-copy operand; endpoints are independent geometry roles."),authoredOnly),
  declaration:sourceProof("Geometry or geometry-bearing declaration; actual type, author owner, public/const distinction required"),
  typedCarrier:sourceProof("Container for a potentially geometry-bearing nested occurrence; the field itself is not evidence of geometry"),
  builtinArgumentLabel:cells(na("Builtin named label is not a Reveal semantic operand; containing owner fallback is separate."),
    na("Builtin label is not an Output semantic operand; owner policy is separate."),
    pending(6,"Named builtin label is copyable only for a single proved geometry argument; the expression is a separate role"),authoredOnly),
  moduleArgumentLabel:cells(pending(2,"Exact named geometry Module argument label only; scalar labels and shorthand are not geometry targets"),
    na("Output authored-code query does not promote exact named Module argument labels; owner fallback is separate."),
    pending(6,"Exact named geometry argument label only; its expression is separately classified"),authoredOnly),
  structuralTarget:cells(pending(4,"Prove existing Canvas owner/container applicability without treating namespace as a drawable"),
    pending(5,"Prove existing output/layout/place/geometry-set/instance applicability"),pending(6,"Prove a legal geometry reference or explicit absence; do not copy an output or namespace as geometry"),authoredOnly),
  syntaxOnly:cells(noPrimary,noPrimary,noPrimary,authoredOnly),
  retired:cells(retired,retired,retired,authoredOnly)
} satisfies Record<keyof typeof revealCopyAuthoredRoleClasses,Row["operations"]>;

const sharedRoleShapes=new Map<string,string>([...registryLedger,...structuredLedger]);
const authoredRows:Row[]=Object.entries(revealCopyAuthoredRoleClasses).flatMap(([kind,ids])=>ids.map(id=>{
  const shape=sharedRoleShapes.get(id);
  if(shape===undefined)throw Error("Unknown authored inventory role: "+id);
  return{id:"authored."+id,shape,operations:authoredClassDisposition[kind as keyof typeof authoredClassDisposition]};
}));

// The semantic and runtime axes are separate from the Source role census.
// Exhaustive typed maps force additions to the actual unions to be classified.
const geometryTargets={
  collectionIndex:"indexed immutable collection",constructionInput:"owned authored construction input",deferredModuleExport:"exact public instance member",
  forGroupOccurrence:"generated iteration occurrence",geometryCarry:"immutable carry generation",geometryValue:"immutable geometry and backing alias",
  geometryValueForBinder:"collection binder",instanceViewMember:"typed instance view",parameter:"geometry parameter",recordFieldValue:"typed Record geometry field",
  sourceGeometry:"authored drawable"
} satisfies Record<ModuleGeometrySourceTarget["kind"],string>;
const propertyTargets={
  collectionParameterLength:"collection parameter length",collectionValueLength:"collection value length",constructionInputScalarSlot:"construction input scalar slot",
  deferredModuleCollectionExportLength:"public collection length",deferredModuleExportProperty:"public geometry property",forGroupOccurrenceProperty:"indexed generated property",
  geometryCarry:"carry property",geometryCollectionIndexProperty:"collection member property",geometryValueForBinder:"binder property",geometryValueProperty:"immutable geometry property",
  instanceViewMemberProperty:"instance-view property",parameterProperty:"parameter property",recordField:"Record field",sourceGeometryProperty:"authored drawable property"
} satisfies Record<ModuleGeometryPropertySourceTarget["kind"],string>;
const referenceRoles={
  coordinatePoint:"inline coordinate or referenced point",derivedPoint:"endpoint-derived point",lineEndpointReference:"line plus endpoint",lineReference:"whole path/line",
  lineReferenceList:"individual path list members",pointReference:"point operand"
} satisfies Record<ModuleGeometryReferenceRole,string>;
const sourceSemanticKinds={
  "geometry-property":"base geometry identity and numeric property selector","geometry-reference":"typed geometry and endpoint selector"
} satisfies Record<DslCanvasRevealSemanticTarget["kind"],string>;
const cadElementKinds={
  angleLengthLine:"drawable",arcLine:"drawable",bezierBulgePoint:"drawable",bezierCurve:"drawable",bezierExtremePoint:"drawable",
  commonTangentLine:"drawable",conditionalGroup:"container",copyLine:"drawable",cornerRadiusArcLine:"drawable",divisionPoint:"drawable",
  edge:"mutation",extendTrim:"mutation",forGroup:"container",freePoint:"drawable",group:"container",image:"presentation",intersectionPoint:"drawable",
  joinedPath:"drawable",line:"drawable",lineDivisionPoint:"drawable",lineTangentOffsetPoint:"drawable",materializedLine:"drawable",
  materializedPath:"drawable",materializedPoint:"drawable",moduleInstance:"container",move:"mutation",offsetLine:"drawable",offsetPoint:"drawable",
  pathReverse:"mutation",polarOffsetPoint:"drawable",polyline:"drawable",splitLine:"drawable",symmetricCopyLine:"drawable",symmetricMove:"mutation",
  text:"presentation",threePointArcLine:"drawable"
} satisfies Record<CadElement["type"],string>;
const computedKinds={
  arcLine:"drawable path",bezierCurve:"drawable path",image:"image presentation",joinedPath:"drawable path",line:"drawable line",
  offsetLine:"drawable path",point:"drawable point",polyline:"drawable path",text:"label presentation"
} satisfies Record<ComputedGeometry["kind"],string>;
const valueKinds={
  arcLine:"immutable arc",bezierCurve:"immutable curve",joinedPath:"immutable joined path",line:"immutable line",offsetLine:"immutable offset path",
  point:"immutable point",polyline:"immutable polyline"
} satisfies Record<ComputedGeometryValue["kind"],string>;
const canvasTargets={semantic:"semantic candidate", "statement-owner":"authored owner fallback"} satisfies Record<DslCanvasRevealSourceTarget["kind"],string>;
const outputTargets={geometry:"drawable",geometrySet:"selected set",group:"runtime group",layout:"layout",output:"print/svg output",place:"specific place",
  semantic:"semantic candidate"} satisfies Record<DslOutputPreviewRevealSourceTarget["kind"],string>;
const outputRuntimeTargets={geometry:"exact placed drawable",group:"exact placed container"} satisfies Record<DslOutputPreviewRevealRuntimeTarget["kind"],string>;
const revealDegradations={"owner-fallback":"authored owner fallback","partial-targets":"partial presented candidate set"} satisfies Record<DslCanvasRevealDegradation["kind"],string>;
const revealOmissions={hidden:"hidden presentation",disabled:"disabled presentation","runtime-target-unavailable":"missing current realization"} satisfies Record<DslCanvasRevealRuntimeOmissionCause,string>;
const immutableOccurrenceFields={
  sourceStatementId:"authored value declaration",instancePath:"exact Module instance path",
  mappedMemberIndex:"immutable map member",runtimeGeneration:"deferred carry generation"
} satisfies Record<keyof GeometryValueOccurrence,string>;
const canvasCopyIdentityFields={
  generation:"selection publication generation",incarnationId:"Canvas invocation incarnation",documentVersion:"exact editor version",hostDocumentUri:"host Source owner",
  normalizedSource:"exact normalized Source bytes",runtimeElementId:"selected runtime element",batchSelectionGeneration:"ordered selection generation",
  generated:"generated occurrence receipt",staleGraph:"stale graph proof",localGraph:"local graph revision",localExample:"exact Example occurrence",
  graph:"document-qualified graph proof"
} satisfies Record<keyof CanvasReferenceCopyIdentity,string>;
const canvasCopyGeneratedFields={
  templateElementId:"generated template identity",ordinal:"selected generated ordinal",occurrencePath:"nested generated occurrence path",
  sourceStatementId:"authored statement owner",sourceDocumentId:"authored document owner",evaluationRequestRevision:"live evaluation request",sourceRevision:"live Source revision"
} satisfies Record<keyof CanvasReferenceCopyGeneratedIdentity,string>;

const typedRows=(prefix:string,table:Record<string,string>,disposition:(reason:string)=>Row["operations"]):Row[]=>
  Object.entries(table).map(([key,shape])=>({id:prefix+"."+key,shape,operations:disposition(shape)}));
const semanticDisposition=(reason:string)=>cells(pending(3,reason+"; exact declaration/instance/stage realization"),
  pending(5,reason+"; exact placement of proved realization"),pending(6,reason+"; legal authored reference or explicit refusal"),pending(7,reason+"; exact reverse ownership if a selectable runtime occurrence exists"));
const runtimeDisposition=(reason:string)=>cells(pending(3,reason+"; exact runtime owner and candidate set"),pending(5,reason+"; prove present placement"),runtimeOnly,
  pending(7,reason+"; selected identity and existing supported copy semantics"));
const semanticRows=[
  ...typedRows("geometryTarget",geometryTargets,semanticDisposition),
  ...typedRows("propertyTarget",propertyTargets,reason=>cells(pending(3,reason+"; prove exact base geometry"),pending(5,reason+"; map base to correct placement"),na("Property itself is not Source geometry Copy target."),pending(7,reason+"; numeric Canvas leaves require exact reference proof"))),
  ...typedRows("referenceRole",referenceRoles,semanticDisposition),
  ...typedRows("authoredTarget",sourceSemanticKinds,reason=>reason===sourceSemanticKinds["geometry-property"]
    ?cells(pending(3,"Exact base geometry and runtime realization for a numeric property"),pending(5,"Map the property's base geometry to exact output placement"),
      na("The numeric property site itself is not a Source geometry-reference Copy target."),
      pending(7,"Numeric Canvas property leaves require separately proved selected geometry and legal spelling"))
    :semanticDisposition(reason)),
  ...typedRows("declarationCategory",declarationCategories,sourceProof),
  ...typedRows("cadElement",cadElementKinds,runtimeDisposition),
  ...typedRows("computed",computedKinds,runtimeDisposition),
  ...typedRows("immutableComputed",valueKinds,reason=>cells(pending(3,reason+"; distinguish immutable value from backing drawable"),pending(5,reason+"; no invented placement"),runtimeOnly,na("A nondrawing value cannot be selected as a drawable; backing drawable is a separate role."))),
  ...typedRows("canvasTarget",canvasTargets,reason=>cells(pending(4,reason),na("Output projection has its own classified source target."),na("Reveal target is not a Source Copy candidate proof."),authoredOnly)),
  ...typedRows("outputSourceTarget",outputTargets,reason=>cells(na("Output-specific target; Canvas target is classified separately."),pending(5,reason),na("Output placement target is not a Source geometry reference."),authoredOnly)),
  ...typedRows("outputRuntimeTarget",outputRuntimeTargets,reason=>cells(na("Output-specific placement target."),pending(5,reason),runtimeOnly,na("Output occurrence is not Canvas selection."))),
  ...typedRows("revealDegradation",revealDegradations,reason=>cells(pending(4,reason),na("Output has its own distinct placement semantics."),na("No Source geometry reference."),na("Reveal presentation is not a Canvas Copy authorization."))),
  ...typedRows("revealOmission",revealOmissions,reason=>cells(pending(4,reason),na("Output inclusion uses its own presentation gate."),na("No independent Source copy target."),na("Reveal refusal is not Copy authorization."))),
  ...typedRows("immutableOccurrenceField",immutableOccurrenceFields,reason=>cells(pending(3,reason),pending(5,reason+"; prove placement"),runtimeOnly,pending(7,reason+"; prove reverse selection owner or explicit refusal"))),
  ...typedRows("canvasCopyIdentityField",canvasCopyIdentityFields,reason=>cells(na("Canvas Copy transport identity, not Reveal target."),na("Canvas Copy transport identity, not Output target."),runtimeOnly,pending(7,reason))),
  ...typedRows("canvasCopyGeneratedField",canvasCopyGeneratedFields,reason=>cells(na("Canvas Copy generated proof field; common generated occurrence is classified separately."),na("Not an Output placement field."),runtimeOnly,pending(7,reason)))
];

// Cross-feature conditions not represented by a single DSL discriminant.
// Keep placement identity separate from runtime occurrence identity.
const conditions={
  rootVsExample:"same name, distinct scoped authored owners",savedGraph:"current root vs saved dependency document",multipleInstances:"zero/one/many live realizations",
  generatedPart:"extract/transformCopy part identity",endpoint:"whole/start/end",processingStage:"authored stage and final geometry",immutableValue:"nondrawing value versus backing drawable",
  partialVisibility:"hidden/partly available runtime set",staleSource:"revision/content mismatch",staleDependency:"changed saved dependency",selectionChanged:"selection/evaluation invalidation",
  cancellation:"cancelled presentation or clipboard choice",multiplePlacements:"same origin at multiple output occurrences",unplaced:"no output placement",privateMember:"public scope and private geometry"
} as const;
const crossCondition=(reason:string)=>cells(pending(4,reason),pending(5,reason),pending(6,reason),pending(7,reason));
const placementOnly=(reason:string)=>cells(na("Canvas Reveal does not choose a print placement."),pending(5,reason),
  na("Source reference identity does not depend on print placement."),na("Canvas selection is not a placed print occurrence."));
const conditionDispositions={
  rootVsExample:crossCondition(conditions.rootVsExample),savedGraph:crossCondition(conditions.savedGraph),
  multipleInstances:crossCondition(conditions.multipleInstances),generatedPart:crossCondition(conditions.generatedPart),
  endpoint:crossCondition(conditions.endpoint),processingStage:crossCondition(conditions.processingStage),
  immutableValue:crossCondition(conditions.immutableValue),
  partialVisibility:cells(pending(4,conditions.partialVisibility),pending(5,"Output inclusion is its own presentation gate, not Canvas visibility"),
    pending(6,"Prove Source Copy does not incorrectly depend on Canvas visibility"),pending(7,conditions.partialVisibility)),
  staleSource:crossCondition(conditions.staleSource),staleDependency:crossCondition(conditions.staleDependency),
  selectionChanged:crossCondition(conditions.selectionChanged),cancellation:crossCondition(conditions.cancellation),
  multiplePlacements:placementOnly(conditions.multiplePlacements),unplaced:placementOnly(conditions.unplaced),
  privateMember:crossCondition(conditions.privateMember)
} satisfies Record<keyof typeof conditions,Row["operations"]>;
const conditionRows:Row[]=Object.entries(conditions).map(([id,shape])=>({id:"condition."+id,shape,operations:conditionDispositions[id as keyof typeof conditions]}));
const baselineRows:Row[]=[
  {id:"baseline.canvasOperand",shape:"point reader from line endpoint",operations:cells(proved("canvas-endpoint","Source owner and line endpoint runtime candidate"),na("Separate Output fixture."),na("Separate Source copy fixture."),na("Not a selection."))},
  {id:"baseline.outputPlace",shape:"two placements of one set",operations:cells(na("Placement has no independent Canvas target."),proved("output-place","Exact placement indices, not merely shared source set."),na("Not a geometry reference."),na("Not a selection."))},
  {id:"baseline.sourceCopy",shape:"whole and endpoint spellings",operations:cells(na("Separate Canvas fixture."),na("Separate output fixture."),proved("source-copy","Exact symbolic endpoint and whole alternatives; numeric property refused."),authoredOnly)},
  {id:"baseline.canvasCopy",shape:"selected Example point",operations:cells(runtimeOnly,runtimeOnly,runtimeOnly,proved("canvas-copy","Runtime selection uses its actual Example owner, not the root point."))}
];
// Independent links from an implemented representative case to the concrete
// role/operation it checks. These do not turn the still-required scope/runtime
// migration into a completed role. The execution receipt must cover this exact
// pair, not another passing operation or a different argument.
const sourceAuthorityLinks=Object.fromEntries((["canvasReveal","outputReveal","sourceCopy"] as const).flatMap(operation=>[
  ["condition.savedGraph/"+operation,"saved-endpoint-authority"],
  ["condition.multipleInstances/"+operation,"saved-endpoint-authority"],
  ["geometryTarget.deferredModuleExport/"+operation,"saved-endpoint-authority"],
  ["condition.staleDependency/"+operation,"stale-saved-authority"]
]));
const partialLinks:Record<string,string>={
  ...sourceAuthorityLinks,
  "condition.generatedPart/canvasReveal":"generated-runtime-stage",
  "condition.processingStage/canvasReveal":"generated-runtime-stage",
  "cadElement.materializedPath/canvasReveal":"generated-runtime-stage",
  "computed.offsetLine/canvasReveal":"generated-runtime-stage",
  "authored.argument.point.offset.from/canvasReveal":"canvas-endpoint",
  "geometryTarget.sourceGeometry/canvasReveal":"canvas-endpoint",
  "referenceRole.derivedPoint/canvasReveal":"canvas-endpoint",
  "authoredTarget.geometry-reference/canvasReveal":"canvas-endpoint",
  "canvasTarget.semantic/canvasReveal":"canvas-endpoint",
  "condition.endpoint/canvasReveal":"canvas-endpoint",
  "authored.statement.layout.placement/outputReveal":"output-place",
  "outputSourceTarget.place/outputReveal":"output-place",
  "condition.multiplePlacements/outputReveal":"output-place",
  "authored.argument.point.offset.from/sourceCopy":"source-copy",
  "geometryTarget.sourceGeometry/sourceCopy":"source-copy",
  "referenceRole.derivedPoint/sourceCopy":"source-copy",
  "authoredTarget.geometry-reference/sourceCopy":"source-copy",
  "condition.endpoint/sourceCopy":"source-copy",
  "authored.scalar.geometryProperty.property/sourceCopy":"source-copy",
  "computed.point/canvasCopy":"canvas-copy",
  "cadElement.freePoint/canvasCopy":"canvas-copy",
  "condition.rootVsExample/canvasCopy":"canvas-copy"
};
const stage45PartialLinks:Record<string,string>={
  "condition.partialVisibility/canvasReveal":"canvas-projected-presentation",
  "revealDegradation.partial-targets/canvasReveal":"canvas-projected-presentation",
  "revealDegradation.owner-fallback/canvasReveal":"canvas-projected-presentation",
  "revealOmission.hidden/canvasReveal":"canvas-projected-presentation",
  "revealOmission.disabled/canvasReveal":"canvas-projected-presentation",
  "revealOmission.runtime-target-unavailable/canvasReveal":"canvas-projected-presentation",
  "condition.unplaced/outputReveal":"root-instance-placement",
  "condition.multiplePlacements/outputReveal":"root-instance-placement",
  "outputRuntimeTarget.group/outputReveal":"root-instance-placement",
  "outputSourceTarget.group/outputReveal":"root-instance-placement"
};
const stage6PartialLinks:Record<string,string>={"condition.savedGraph/sourceCopy":"public-copy-identity","geometryTarget.deferredModuleExport/sourceCopy":"public-copy-identity"};
const stage6ExtraLinks:Record<string,string>={
 "condition.savedGraph/sourceCopy":"retained-root-public-copy",
 "geometryTarget.deferredModuleExport/sourceCopy":"retained-root-public-copy",
 "authored.builtin.lineAngle.0.0/sourceCopy":"builtin-endpoint-copy",
 "authored.builtin.lineAngle.0.1/sourceCopy":"builtin-endpoint-copy",
 "condition.endpoint/sourceCopy":"builtin-endpoint-copy"
};
const ledger=[...authoredRows,...semanticRows,...conditionRows,...baselineRows].map(row=>({
  ...row,operations:Object.fromEntries(operations.map(operation=>{
    const link=row.id+"/"+operation;
    const proofs=[partialLinks[link],stage45PartialLinks[link],stage6PartialLinks[link],stage6ExtraLinks[link]].filter((proof):proof is string=>!!proof);
    return [operation,{...row.operations[operation],...(proofs.length?{partialEvidence:proofs}:{})}];
  })) as Row["operations"]
}));
const requiredAuthoredRows=(inventory:readonly InventoryRole[])=>inventory.map(row=>({id:"authored."+row.id,shape:row.shape}));
// Required axes come from the discriminant maps independently of the
// disposition row builder. Omitting an entire row family cannot remove its
// obligation; the compile-time maps also guard newly introduced union kinds.
const requiredTypedRows=([
  ["geometryTarget",geometryTargets],["propertyTarget",propertyTargets],["referenceRole",referenceRoles],["authoredTarget",sourceSemanticKinds],
  ["declarationCategory",declarationCategories],["cadElement",cadElementKinds],["computed",computedKinds],["immutableComputed",valueKinds],
  ["canvasTarget",canvasTargets],["outputSourceTarget",outputTargets],["outputRuntimeTarget",outputRuntimeTargets],
  ["revealDegradation",revealDegradations],["revealOmission",revealOmissions],["immutableOccurrenceField",immutableOccurrenceFields],
  ["canvasCopyIdentityField",canvasCopyIdentityFields],["canvasCopyGeneratedField",canvasCopyGeneratedFields],["condition",conditions]
] as const).flatMap(([prefix,table])=>Object.entries(table).map(([key,shape])=>({id:prefix+"."+key,shape})));
const requiredBaselineRows=[
  {id:"baseline.canvasOperand",shape:"point reader from line endpoint"},{id:"baseline.outputPlace",shape:"two placements of one set"},
  {id:"baseline.sourceCopy",shape:"whole and endpoint spellings"},{id:"baseline.canvasCopy",shape:"selected Example point"}
];
const verifyLedger=(inventory:readonly {id:string;shape:string}[],rows:readonly Row[],evidence:ReadonlyMap<string,ReadonlySet<string>>)=>{
  const byId=new Map(rows.map(row=>[row.id,row]));if(byId.size!==rows.length)throw Error("duplicate role");
  for(const required of inventory){
    const row=byId.get(required.id);if(!row||row.shape!==required.shape)throw Error("unclassified/changed role "+required.id);
    for(const operation of operations){
      const disposition=row.operations[operation];
      if(!disposition||!disposition.reason.trim())throw Error("missing disposition "+required.id+" "+operation);
      if(disposition.status==="migration-needed"&&disposition.issue!==2947)throw Error("untracked migration "+required.id);
      for(const proof of [disposition.status==="existing-proof"?disposition.evidence:undefined,...disposition.partialEvidence??[]]){
        if(proof&&!evidence.get(proof)?.has(required.id+"/"+operation))
          throw Error("missing/unrelated verification "+required.id+" "+operation);
      }
    }
    byId.delete(required.id);
  }
  if(byId.size)throw Error("unknown role "+[...byId.keys()][0]);
  // Every successfully executed, independently assigned proof link must
  // also remain present in its exact ledger cell. Losing an attachment or
  // downgrading a proof to pending cannot silently erase the obligation.
  const byRole=new Map(rows.map(row=>[row.id,row]));
  for(const [proof,links] of evidence)for(const link of links){
    const last=link.lastIndexOf("/"),id=link.slice(0,last),operation=link.slice(last+1) as Operation;
    const cell=byRole.get(id)?.operations[operation];
    if(!cell||!((cell.status==="existing-proof"&&cell.evidence===proof)||cell.partialEvidence?.includes(proof)))
      throw Error("proof link removed "+link);
  }
};

const view=(lines:string[])=>{
  const normalizedSource=lines.join("\n"),source={normalizedSource,sourceRevision:1};
  const preparsed=parseDslSnapshot(source,true);
  const compiled=compileDslDocument(normalizedSource,{preparsed,sourceRevision:1,stagedRootScalarReferenceRoles:true,
    assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"ledger:"+i]))});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Expected complete source");
  return{source,compiled,at:(token:string)=>{const from=normalizedSource.indexOf(token);if(from<0)throw Error("Missing token "+token);return from;}};
};
const proofCases=[
  {id:"retained-root-public-copy",roles:["condition.savedGraph/sourceCopy","geometryTarget.deferredModuleExport/sourceCopy"],run:proveRetainedRootPublicCopy},
  {id:"builtin-endpoint-copy",roles:["authored.builtin.lineAngle.0.0/sourceCopy","authored.builtin.lineAngle.0.1/sourceCopy","condition.endpoint/sourceCopy"],run:proveBuiltinEndpointCopy},
  {id:"public-copy-identity",roles:["condition.savedGraph/sourceCopy","geometryTarget.deferredModuleExport/sourceCopy"],run:provePublicCopyIdentity},
  {id:"canvas-projected-presentation",roles:["condition.partialVisibility/canvasReveal","revealDegradation.partial-targets/canvasReveal","revealDegradation.owner-fallback/canvasReveal","revealOmission.hidden/canvasReveal","revealOmission.disabled/canvasReveal","revealOmission.runtime-target-unavailable/canvasReveal"],run:proveProjectedCanvasPresentation},
  {id:"root-instance-placement",roles:["condition.unplaced/outputReveal","condition.multiplePlacements/outputReveal","outputRuntimeTarget.group/outputReveal","outputSourceTarget.group/outputReveal"],run:proveRootInstancePlacement},
  {id:"generated-runtime-stage",roles:["condition.generatedPart/canvasReveal","condition.processingStage/canvasReveal",
    "cadElement.materializedPath/canvasReveal","computed.offsetLine/canvasReveal"],run:proveGeneratedRuntimeStageOwnership},
  {id:"canvas-endpoint",roles:["baseline.canvasOperand/canvasReveal","authored.argument.point.offset.from/canvasReveal",
    "geometryTarget.sourceGeometry/canvasReveal","referenceRole.derivedPoint/canvasReveal","authoredTarget.geometry-reference/canvasReveal","canvasTarget.semantic/canvasReveal","condition.endpoint/canvasReveal"],run:()=>{
    const {source,compiled,at}=view(["nui 1","line L=segment(start:(0,0),end:(10,0))","point P=offset(from:L#end,dx:1,dy:0)"]);
    const result=queryDslCanvasRevealSourceTarget({source,compiled,position:at("L#end")+1});
    expect(result).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{kind:"geometry-reference",sourceStatementIndex:2,reference:{source:"L#end",role:"derivedPoint",target:{kind:"sourceGeometry",statementIndex:1,pointKey:"end"}}}}});
    if(result.status!=="resolved")throw Error("No reference");
    expect(projectDslRevealRuntimeTarget({target:result.target,compiled,moduleGeometryRuntime:compiled.moduleGeometryRuntime,elements:compiled.document!.elements}).candidates)
      .toEqual([compiled.statementMap!.elementIdByStatementIndex.get(1)]);
  }},
  {id:"output-place",roles:["baseline.outputPlace/outputReveal","authored.statement.layout.placement/outputReveal","outputSourceTarget.place/outputReveal","condition.multiplePlacements/outputReveal"],run:()=>{
    const {source,compiled,at}=view(["nui 1","namespace Body {","line L=segment(start:(0,0),end:(10,0))","}","group Parts=Body::*","layout Plan {","place Parts(at:(0,0))","place Parts(at:(50,0))","}","svg S(layout:Plan,layers:[default])"]);
    for(const [token,index] of [["place Parts(at:(0",0],["place Parts(at:(50",1]] as const){
      expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position:at(token)+1})).toMatchObject({status:"resolved",target:{kind:"place",placementIndex:index}});
    }
  }},
  {id:"source-copy",roles:["baseline.sourceCopy/sourceCopy","authored.argument.point.offset.from/sourceCopy","geometryTarget.sourceGeometry/sourceCopy",
    "referenceRole.derivedPoint/sourceCopy","authoredTarget.geometry-reference/sourceCopy","condition.endpoint/sourceCopy","authored.scalar.geometryProperty.property/sourceCopy"],run:()=>{
    const {source,compiled,at}=view(["nui 1","namespace Body {","line L=segment(start:(0,0),end:(10,0))","point P=offset(from:L#end,dx:1,dy:0)","const Size:number=L#length","}"]);
    expect(queryDslSourceGeometryReferenceCopy(source,compiled,at("L#end")+1)).toEqual([
      {text:"::Body::L#end",kind:"full"},{text:"Body::L#end",kind:"equivalent"},{text:"L#end",kind:"equivalent"},{text:"::Body::L",kind:"whole"}]);
    const body=compiled.sourceSemanticAnalysis?.rootGeometryReferencesByStatementId.get(compiled.statementMap!.statementIdByStatementIndex!.get(3)!);
    expect(body?.some(site=>site.reference.role==="derivedPoint"&&site.reference.target?.kind==="sourceGeometry"&&site.reference.source==="L#end")).toBe(true);
    expect(queryDslSourceGeometryReferenceCopy(source,compiled,at("#length")+2)).toEqual([]);
  }},
  {id:"canvas-copy",roles:["baseline.canvasCopy/canvasCopy","computed.point/canvasCopy","cadElement.freePoint/canvasCopy","condition.rootVsExample/canvasCopy"],run:()=>{
    const {compiled}=view(["nui 1","point A=coordinate(x:1,y:2)","example {","namespace Body {","point A=coordinate(x:90,y:80)","}","}"]);
    const elements=compiled.document!.elements;
    const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:{...compiled,document:compiled.document!,statementMap:compiled.statementMap!},evaluationLimitIndex:undefined}));
    expect(evaluation.errors).toEqual([]);
    const selected=elements.find(element=>{const geometry=evaluation.computedGeometry.get(element.id);return geometry?.kind==="point"&&geometry.x===90&&geometry.y===80;});
    expect(selected).toMatchObject({type:"freePoint",name:"A"});
    const layers=projectCanvasLayerPresentation({compiledDocument:compiled,elements,evaluation,moduleMaterialization:compiled.moduleMaterialization,sourceVisibility:true});
    const eligible=canvasPresentationEligibleElementIds({elements,evaluation,showCanvasPoints:true,canvasLayerPresentation:layers});
    const candidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:selected!.id,canvasEligibleElementIds:eligible,stagedAuthoredMembers:true,singleCanvasCopy:true});
    const leaves=canvasReferenceCopyLeavesForCandidate(candidate,true);
    expect(leaves).toEqual([expect.objectContaining({sourceText:"Body::A",exampleTailScope:true})]);
  }}
] as const;
describe("#2947 four operation coverage ledger",()=>{
  it("executes all representative proofs and checks the independent role/evidence census in isolation",async()=>{
    // Proof bodies and receipt validation are one isolated test: execution
    // order/shuffling cannot hide a proof or fail a valid independent case.
    const verified=new Map<string,ReadonlySet<string>>();
    for(const proof of proofCases){
      await proof.run();verified.set(proof.id,new Set(proof.roles));
    }
    await proveSavedEndpointSourceAuthority();
    verified.set("saved-endpoint-authority",new Set(["condition.savedGraph/canvasReveal","condition.savedGraph/outputReveal","condition.savedGraph/sourceCopy",
      "condition.multipleInstances/canvasReveal","condition.multipleInstances/outputReveal","condition.multipleInstances/sourceCopy",
      "geometryTarget.deferredModuleExport/canvasReveal","geometryTarget.deferredModuleExport/outputReveal","geometryTarget.deferredModuleExport/sourceCopy"]));
    await proveStaleSavedSourceAuthority();
    verified.set("stale-saved-authority",new Set(["condition.staleDependency/canvasReveal","condition.staleDependency/outputReveal","condition.staleDependency/sourceCopy"]));
    // Semantic/runtime discriminants have compile-time exhaustive typed maps;
    // the independent authored inventory is compared at runtime.
    const inventory=[...requiredAuthoredRows(authoredInventory()),...requiredTypedRows,...requiredBaselineRows];
    expect(()=>verifyLedger(inventory,ledger,verified)).not.toThrow();
    for(const [key,evidence] of [...Object.entries(partialLinks),...Object.entries(stage45PartialLinks),...Object.entries(stage6PartialLinks),...Object.entries(stage6ExtraLinks)]) {
      expect(verified.get(evidence)?.has(key)).toBe(true);
    }
    expect(()=>verifyLedger([...inventory,{id:"authored.argument.future",shape:"reference"}],ledger,verified)).toThrow("unclassified");
    expect(()=>verifyLedger(inventory,ledger.slice(1),verified)).toThrow("unclassified");
    expect(()=>verifyLedger(inventory,ledger.filter(row=>!row.id.startsWith("geometryTarget.")),verified)).toThrow("unclassified/changed role geometryTarget");
    expect(()=>verifyLedger(inventory,ledger.filter(row=>row.id!=="baseline.canvasCopy"),verified)).toThrow("unclassified/changed role baseline.canvasCopy");
    expect(()=>verifyLedger(inventory,ledger.filter(row=>row.id!=="condition.multiplePlacements"),verified)).toThrow("unclassified/changed role condition.multiplePlacements");
    expect(()=>verifyLedger(inventory,[...ledger,ledger[0]!],verified)).toThrow("duplicate role");
    expect(()=>verifyLedger(inventory,ledger,new Map([...verified].filter(([id])=>id!=="source-copy")))).toThrow("missing/unrelated verification");
    expect(()=>verifyLedger(inventory,ledger,new Map([...verified].filter(([id])=>id!=="generated-runtime-stage")))).toThrow("missing/unrelated verification");
    expect(()=>verifyLedger(inventory,ledger,new Map([...verified].map(([id,roles])=>[id,id==="source-copy"?new Set(["baseline.canvasOperand/canvasReveal"]):roles])))).toThrow("missing/unrelated verification");
    const withoutPlacementLink=ledger.map(row=>row.id==="condition.unplaced"?{...row,operations:{...row.operations,outputReveal:{...row.operations.outputReveal,partialEvidence:undefined}}}:row);
    expect(()=>verifyLedger(inventory,withoutPlacementLink,verified)).toThrow("proof link removed condition.unplaced/outputReveal");
    expect(()=>verifyLedger(inventory,ledger,new Map([...verified].filter(([id])=>id!=="canvas-projected-presentation")))).toThrow("missing/unrelated verification");
    const removeLink=ledger.map(row=>row.id==="condition.endpoint"?{...row,operations:{...row.operations,sourceCopy:{...row.operations.sourceCopy,partialEvidence:undefined}}}:row);
    expect(()=>verifyLedger(inventory,removeLink,verified)).toThrow("proof link removed condition.endpoint/sourceCopy");
    const downgrade=ledger.map(row=>row.id==="baseline.canvasOperand"?{...row,operations:{...row.operations,canvasReveal:pending(4,"Wrongly downgraded proof")}}:row);
    expect(()=>verifyLedger(inventory,downgrade,verified)).toThrow("proof link removed baseline.canvasOperand/canvasReveal");
    expect(ledger.find(row=>row.id==="authored.scalar.call.named-label")?.operations.canvasReveal.status).toBe("not-applicable");
    expect(ledger.find(row=>row.id==="authoredTarget.geometry-property")?.operations.sourceCopy.status).toBe("not-applicable");
  });
});
