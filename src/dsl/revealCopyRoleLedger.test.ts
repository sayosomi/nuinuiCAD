import { requiredRevealCopyHostCases,verifyRevealCopyHostRegistration,requiredRevealCopySourceHostCases,verifyRevealCopySourceHostRegistration,requiredRevealLifecycleHostCases,verifyRevealLifecycleHostRegistration,verifyImmutableGeometryRevealHostRegistration } from "../../test/revealCopyRegisteredCaseInventory";
import { registeredCanvasCases } from "../../test/registeredCanvasCases";
import { proveIntegratedRevealCopy,provePrivateAndLayerPlacement,proveSavedGeneratedPublicCopy } from "../../test/revealCopyIntegratedFixture";
import { proveGeneratedRuntimeStageOwnership,proveProjectedCanvasPresentation,proveRootInstancePlacement,provePublicCopyIdentity,proveRetainedRootPublicCopy,proveBuiltinEndpointCopy } from "../../test/revealCopyRuntimeOwnershipProof";
import { afterAll, describe, expect, it } from "vitest";
import { withRegisteredHostProof } from "../../test/registeredHostProof";
import {
  compileDslDocument, parseDslSnapshot, parseDslCallStatement, allConstructionSpecs, constructionForElementType, queryDslCanvasRevealSourceTarget, projectDslRevealRuntimeTarget, projectDslRevealImmutableGeometry,
  queryDslOutputPreviewRevealSourceTarget, queryDslSourceGeometryReferenceCopy,projectDslOutputPreviewRevealRuntimeTarget,
  type ModuleGeometrySourceTarget, type ModuleGeometryPropertySourceTarget, type ModuleGeometryReferenceRole,
  type DslCanvasRevealSourceTarget, type DslOutputPreviewRevealSourceTarget, type DslOutputPreviewRevealRuntimeTarget,
  type DslCanvasRevealSemanticTarget, type DslCanvasRevealDegradation, type DslCanvasRevealRuntimeOmissionCause,
  type GeometryValueOccurrence, sourceOwnerForRuntimeElementId, geometryValueOccurrenceKey
} from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { CadElement } from "../types/geometry";
import type { ComputedGeometry, ComputedGeometryValue } from "../geometry/evaluationTypes";
import { authoredInventory, type InventoryRole } from "../../packages/nui-language/test-support/identifierAuthoredInventory";
import { proveSavedEndpointSourceAuthority,proveStaleSavedSourceAuthority } from "../../packages/nui-language/test-support/dslAuthoredGeometrySiteProof";
import { registryLedger,structuredLedger } from "../../packages/nui-language/test-support/identifierRoleLedgerRows";
import { revealCopyAuthoredRoleClasses, revealCopyDeclarationCategories as declarationCategories } from "../../packages/nui-language/test-support/revealCopyAuthoredRoleClasses";
import { currentImmutableRevealGeometry } from "../vscode/canvasImmutableGeometryReveal";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { projectCanvasLayerPresentation } from "../model/canvasLayerPresentation";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { referencePickCandidateForSelectedElement } from "../model/referencePickCandidates";
import { canvasReferenceCopyLeavesForCandidate } from "../vscode/canvasReferenceCopy";
import { revealCopyConstructionCases,revealCopyConstructionRoleId,verifyRevealCopyConstructionRoleCensus,proveRevealCopyConstructionRole,revealCopyBuiltinCases,proveRevealCopyBuiltinRole,revealCopyDeclarationCases,proveRevealCopyDeclarationRole,revealCopyStructuredCases,proveRevealCopyStructuredRole,revealCopyGeneratedHeadCases,proveRevealCopyGeneratedHeadRole,proveRevealCopyNamedBuiltinLabel,proveRevealCopyGeometryProperty,proveRevealCopyNamedModuleLabel,revealCopyRuntimeConstructionCases,revealCopyImmutableCases,proveRevealCopyImmutableRole } from "../../test/revealCopyConstructionProof";
import { validCanvasReferenceCopyGeneratedIdentity,currentCanvasReferenceCopyGeneratedFrame,type CanvasReferenceCopyIdentity,type CanvasReferenceCopyGeneratedIdentity } from "../vscode/canvasReferenceCopyProtocol";

const operations=["canvasReveal","outputReveal","sourceCopy","canvasCopy"] as const;
type Operation=typeof operations[number];
type Stage=2|3|4|5|6|7;
type Disposition=(
  |{status:"migration-needed";stage:Stage;reason:string;issue:2947}
  |{status:"not-applicable";reason:string}
  |{status:"known-unsupported";reason:string;issue:3027;evidence:string}
  |{status:"existing-proof";reason:string;evidence:string}
  |{status:"registered-proof";reason:string;evidence:string}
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
  loopMember:cells(na("Selected iteration value does not add a Canvas Reveal operand in #2163."),
    na("Selected iteration value is not a placement."),
    na("No new Copy Reference authoring in #2163; #2164 is the follow-up."),authoredOnly),
  geometryOperand:sourceProof("Concrete typed operand, whole or endpoint, resolved including list members and generated provenance"),
  geometryProperty:cells(pending(2,"Geometry owner and exact numeric property site; Reveal uses the proved base geometry"),
    pending(5,"Property site resolves the base geometry, then exact output placement"),na("Numeric geometry-property expression is not a Source geometry reference-copy operand; endpoints are independent geometry roles."),authoredOnly),
  declaration:sourceProof("Geometry or geometry-bearing declaration; actual type, author owner, public/const distinction required"),
  typedCarrier:cells(na("The carrier is not an independent geometry identity. A concrete nested geometry operand/property and containing-statement fallback are classified separately."),
    na("The carrier is not an independent placement. The typed nested occurrence and Output owner fallback have their own roles."),
    na("The container/expression itself is not a symbolic geometry reference. Copy requires a separately classified nested typed occurrence."),authoredOnly),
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
  sourceGeometry:"authored drawable",loopMemberGeometry:"typed selected iteration binder value"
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
const canvasTargets={semantic:"semantic candidate", "statement-owner":"authored owner fallback", "container-declaration":"exact authored logical container membership"} satisfies Record<DslCanvasRevealSourceTarget["kind"],string>;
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
// Source semantic discriminants describe the caret's authored operand. The
// Canvas copy input is an actual selected runtime element and not a caret or
// a source target. Its independent runtime/receipt rows below own that proof.
// This exhaustive input-key table also forces a reclassification if the
// selection API ever gains an authored source-target input.
const canvasCopyInputKeys={compiled:"current compiler document",evaluation:"current evaluation",selectedElementId:"selected runtime identity",canvasEligibleElementIds:"current selectable set",singleCanvasCopy:"single-copy policy",stagedAuthoredMembers:"source spelling mode"} satisfies Record<keyof Parameters<typeof referencePickCandidateForSelectedElement>[0],string>;
const sourceRoleNotCanvasInput=na("Source caret semantic discriminant is not a Canvas Copy selection input; exact runtime owner and selected leaf have separate classified roles.");
const semanticDisposition=(reason:string)=>cells(pending(3,reason+"; exact declaration/instance/stage realization"),
  pending(5,reason+"; exact placement of proved realization"),pending(6,reason+"; legal authored reference or explicit refusal"),sourceRoleNotCanvasInput);
const runtimeDisposition=(reason:string)=>cells(pending(3,reason+"; exact runtime owner and candidate set"),pending(5,reason+"; prove present placement"),runtimeOnly,
  pending(7,reason+"; selected identity and existing supported copy semantics"));
const semanticRows=[
  ...typedRows("geometryTarget",geometryTargets,reason=>reason===geometryTargets.loopMemberGeometry
    ?cells(na("No new Canvas Reveal authority for a captured iteration value in #2163."),
      na("Loop binder value is not a proved output placement."),
      na("Canvas/Source geometry reference authoring for loop-member values is outside #2163; #2164 owns follow-up."),
      sourceRoleNotCanvasInput)
    :semanticDisposition(reason)),
  ...typedRows("propertyTarget",propertyTargets,reason=>cells(pending(3,reason+"; prove exact base geometry"),pending(5,reason+"; map base to correct placement"),na("Property itself is not Source geometry Copy target."),sourceRoleNotCanvasInput)),
  ...typedRows("referenceRole",referenceRoles,semanticDisposition),
  ...typedRows("authoredTarget",sourceSemanticKinds,reason=>reason===sourceSemanticKinds["geometry-property"]
    ?cells(pending(3,"Exact base geometry and runtime realization for a numeric property"),pending(5,"Map the property's base geometry to exact output placement"),
      na("The numeric property site itself is not a Source geometry-reference Copy target."),
      sourceRoleNotCanvasInput)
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
  ...typedRows("immutableOccurrenceField",immutableOccurrenceFields,reason=>cells(pending(3,reason),na("Output projection maps drawable owners/placement; immutable-line overlay occurrence metadata belongs only to Canvas."),runtimeOnly,na("Immutable value occurrence metadata is not a selected drawable identity; actual backing drawable and selection transport have separate roles."))),
  ...typedRows("canvasCopyIdentityField",canvasCopyIdentityFields,reason=>cells(na("Canvas Copy transport identity, not Reveal target."),na("Canvas Copy transport identity, not Output target."),runtimeOnly,pending(7,reason))),
  ...typedRows("canvasCopyGeneratedField",canvasCopyGeneratedFields,reason=>cells(na("Canvas Copy generated proof field; common generated occurrence is classified separately."),na("Not an Output placement field."),runtimeOnly,pending(7,reason)))
];

// Cross-feature conditions not represented by a single DSL discriminant.
// Keep placement identity separate from runtime occurrence identity.
const conditions={
  rootVsExample:"same name, distinct scoped authored owners",savedGraph:"current root vs saved dependency document",multipleInstances:"zero/one/many live realizations",
  generatedPart:"extract/transformCopy part identity",endpoint:"whole/start/end",processingStage:"authored stage and final geometry",immutableValue:"nondrawing value versus backing drawable",
  partialVisibility:"hidden/partly available runtime set",staleSource:"revision/content mismatch",staleDependency:"changed saved dependency",selectionChanged:"selection/evaluation invalidation",
  cancellation:"cancelled presentation or clipboard choice",multiplePlacements:"same origin at multiple output occurrences",unplaced:"no output placement",privateMember:"public scope and private geometry",
  importedGeneratedPublicCopy:"saved external Module generated public path, existing Canvas Copy unsupported position"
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
  privateMember:crossCondition(conditions.privateMember),
  importedGeneratedPublicCopy:cells(proved("combined-real-runtime","Exact imported generated part Reveal."),proved("combined-real-runtime","Exact placed imported generated part."),proved("combined-real-runtime","Legal public reference and endpoint."),proved("combined-real-runtime","Exact public generated alias and endpoints round-trip to the selected call occurrence."))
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
const retiredMutationForms=[["edge", "edge(end1:L#end,end2:Rail#start,index:0)", ["end1", "end2", "index"]], ["extend", "extend(end:L#end,to:B)", ["end", "to"]], ["move", "move(targets:[L],from:A,to:B,scale:2,angleDeg:45,mirrorX:true)", ["targets", "from", "to", "scale", "angleDeg", "mirrorX"]], ["mirrorMove", "mirrorMove(targets:[L],axis1:A,axis2:B)", ["targets", "axis1", "axis2"]], ["reverse", "reverse(target:L)", ["target"]]] as const;
const retiredMutationLinks=Object.fromEntries(retiredMutationForms.flatMap(([kind,,fields])=>fields.flatMap(field=>(["canvasReveal","outputReveal","sourceCopy"] as const).map(operation=>["authored.argument.mutation."+kind+"."+field+"/"+operation,"retired-mutation-syntax"]))));
const integratedCompleteLinks=new Set([...["rootVsExample","generatedPart","endpoint","processingStage"].flatMap(condition=>operations.map(operation=>"condition."+condition+"/"+operation)),
 "condition.multiplePlacements/outputReveal","condition.unplaced/outputReveal","outputRuntimeTarget.geometry/outputReveal"]);
const integratedPartialLinks=Object.fromEntries([...integratedCompleteLinks,...["savedGraph","multipleInstances"].flatMap(condition=>operations.map(operation=>"condition."+condition+"/"+operation))].map(link=>[link,"combined-real-runtime"]));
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
  "geometryTarget.sourceGeometry/canvasReveal":"canvas-endpoint",
  "referenceRole.derivedPoint/canvasReveal":"canvas-endpoint",
  "authoredTarget.geometry-reference/canvasReveal":"canvas-endpoint",
  "canvasTarget.semantic/canvasReveal":"canvas-endpoint",
  "condition.endpoint/canvasReveal":"canvas-endpoint",
  "authored.statement.layout.placement/outputReveal":"output-place",
  "outputSourceTarget.place/outputReveal":"output-place",
  "condition.multiplePlacements/outputReveal":"output-place",
  "geometryTarget.sourceGeometry/sourceCopy":"source-copy",
  "referenceRole.derivedPoint/sourceCopy":"source-copy",
  "authoredTarget.geometry-reference/sourceCopy":"source-copy",
  "condition.endpoint/sourceCopy":"source-copy",
  "authored.scalar.geometryProperty.property/sourceCopy":"source-copy",
  "condition.rootVsExample/canvasCopy":"canvas-copy"
};
const lifecycleHostRoles=[...new Set(requiredRevealLifecycleHostCases.flatMap(([,cases])=>cases.flatMap(([, ,roles])=>roles)))];
const lifecycleHostLinks=Object.fromEntries(lifecycleHostRoles.map(role=>[role,"registered-lifecycle-host"]));
const registeredSourceHostRoles=[...new Set(requiredRevealCopySourceHostCases.flatMap(([, ,roles])=>roles))];
const registeredSourceHostLinks=Object.fromEntries(registeredSourceHostRoles.map(role=>[role,"registered-source-host"]));
const registeredHostRoles=[...new Set(requiredRevealCopyHostCases.flatMap(([, ,roles])=>roles))];
const registeredHostCompleteLinks=new Set([
  "condition.generatedPart/canvasCopy","condition.multipleInstances/canvasCopy","condition.privateMember/canvasCopy","condition.staleDependency/canvasCopy",
  "condition.staleSource/canvasCopy","condition.selectionChanged/canvasCopy","condition.cancellation/canvasCopy","condition.endpoint/canvasCopy",
  "condition.rootVsExample/canvasCopy","condition.partialVisibility/canvasCopy","condition.savedGraph/canvasCopy",
  "canvasCopyIdentityField.documentVersion/canvasCopy","canvasCopyIdentityField.normalizedSource/canvasCopy","canvasCopyIdentityField.generation/canvasCopy",
  "canvasCopyIdentityField.runtimeElementId/canvasCopy","canvasCopyIdentityField.batchSelectionGeneration/canvasCopy","canvasCopyGeneratedField.ordinal/canvasCopy",
  "canvasCopyIdentityField.localExample/canvasCopy","canvasCopyGeneratedField.templateElementId/canvasCopy","canvasCopyGeneratedField.occurrencePath/canvasCopy","canvasCopyGeneratedField.sourceStatementId/canvasCopy","canvasCopyGeneratedField.sourceDocumentId/canvasCopy","canvasCopyGeneratedField.evaluationRequestRevision/canvasCopy","canvasCopyGeneratedField.sourceRevision/canvasCopy"
]);
const registeredHostLinks=Object.fromEntries(registeredHostRoles.map(role=>[role,"registered-canvas-host"]));
const generatedShapePartialLinks:Record<string,string>={
  "canvasCopyIdentityField.generated/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.templateElementId/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.ordinal/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.occurrencePath/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.sourceStatementId/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.sourceDocumentId/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.evaluationRequestRevision/canvasCopy":"generated-copy-shape",
  "canvasCopyGeneratedField.sourceRevision/canvasCopy":"generated-copy-shape"
};
const proveGeneratedCopyShape=()=>{
 const host="file:///root.nui";
 const generated:CanvasReferenceCopyGeneratedIdentity={templateElementId:"Template",ordinal:1,occurrencePath:[{templateForGroupId:"Loop",iterationIndex:1}],sourceStatementId:"S",sourceDocumentId:host,evaluationRequestRevision:8,sourceRevision:7};
 const identity:CanvasReferenceCopyIdentity={generation:4,incarnationId:"I",documentVersion:3,hostDocumentUri:host,normalizedSource:"nui 1",runtimeElementId:"Occurrence",generated,
  graph:{rootDocumentId:host,graphRevision:6,sourceRevision:7,evaluationRequestId:8,instancePath:[],sourceDocumentId:host,sourceStatementId:"S"}};
 expect(validCanvasReferenceCopyGeneratedIdentity(identity)).toBe(true);
 expect(currentCanvasReferenceCopyGeneratedFrame(identity,8,7)).toBe(true);
 expect(currentCanvasReferenceCopyGeneratedFrame(identity,9,7)).toBe(false);
 expect(currentCanvasReferenceCopyGeneratedFrame({...identity,graph:undefined},8,7)).toBe(true);
 expect(currentCanvasReferenceCopyGeneratedFrame({...identity,graph:undefined},8,6)).toBe(false);
 const mutations:Partial<CanvasReferenceCopyGeneratedIdentity>[]=[
  {templateElementId:"Occurrence"},{ordinal:-1},{ordinal:1.5},{occurrencePath:[]},{occurrencePath:[{templateForGroupId:"Loop",iterationIndex:-1}]},
  {sourceStatementId:"other"},{sourceDocumentId:"file:///other.nui"},{evaluationRequestRevision:-1},{sourceRevision:6}
 ];
 for(const mutation of mutations)
  expect(validCanvasReferenceCopyGeneratedIdentity({...identity,generated:{...generated,...mutation}}),JSON.stringify(mutation)).toBe(false);
 expect(validCanvasReferenceCopyGeneratedIdentity({...identity,graph:{...identity.graph!,instancePath:["M"]}})).toBe(false);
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
// The role matrix supplies one exact concrete witness for every registered
// construction reference slot, in both local and saved graph contexts. Other
// source/runtime categories retain their own separate proof obligations.
// Schema descriptors and parser field aliases are not another operation
// implementation; link them to the exact concrete typed position witnessed.
const constructionAliases:Record<string,readonly string[]>={
 "point.offset.from":["authored.parameterKind.reference","geometryTarget.sourceGeometry","referenceRole.pointReference","authoredTarget.geometry-reference","canvasTarget.semantic"],
 "point.intersection.line1":["authored.parameterKind.lineReference","referenceRole.lineReference"],
 "line.offset.sources":["authored.parameterKind.lineReferenceList","referenceRole.lineReferenceList"],
 "line.polyline.points":["authored.parameterKind.pointReferenceList","authored.special.points"],
 "point.onLine.from":["authored.parameterKind.lineEndpointReference","referenceRole.lineEndpointReference"],
 "curve.bezier.intermediates":["authored.special.intermediates"]
};
const constructionAliasOperations=(role:string)=>role==="canvasTarget.semantic"?["canvasReveal"]:["canvasReveal","outputReveal","sourceCopy"];
const constructionRoleProofs=revealCopyConstructionCases.map(([form,key,token])=>{
  const role=revealCopyConstructionRoleId(form,key),rowId="authored.argument."+role;
  return {id:"construction:"+role,roles:[...["canvasReveal","outputReveal","sourceCopy"].map(operation=>rowId+"/"+operation),...(constructionAliases[role]??[]).flatMap(alias=>constructionAliasOperations(alias).map(operation=>alias+"/"+operation))],
    run:async()=>{await proveRevealCopyConstructionRole({form,key,token,saved:false});
      await proveRevealCopyConstructionRole({form,key,token,saved:true});}};
});
const structuredRoleProofs=revealCopyStructuredCases.map(([role,form,prefix,token])=>({id:role,roles:["canvasReveal","outputReveal","sourceCopy"].map(operation=>"authored."+role+"/"+operation),run:async()=>{await proveRevealCopyStructuredRole({form,prefix,token,saved:false});await proveRevealCopyStructuredRole({form,prefix,token,saved:true});}}));
const generatedAliases:Record<string,readonly string[]>={
 "generated.extract.parts":["authored.statement.extract.interval-endpoints","authored.intervalPartField.right"],
 "generated.transformCopy.parts":["authored.statement.extract.member-source","authored.sourcePartField.source"]
};
const generatedHeadProofs=revealCopyGeneratedHeadCases.map(([role,form,prefix,token,ownerOnly])=>({id:role,roles:[...["canvasReveal","outputReveal","sourceCopy"].map(operation=>"authored."+role+"/"+operation),...(generatedAliases[role]??[]).flatMap(alias=>["canvasReveal","outputReveal","sourceCopy"].map(operation=>alias+"/"+operation))],run:async()=>{await proveRevealCopyGeneratedHeadRole({form,prefix,token,ownerOnly,saved:false});await proveRevealCopyGeneratedHeadRole({form,prefix,token,ownerOnly,saved:true});}}));
const structuralCases=[
 ["namespace G",10,null,["authored.statement.namespace.name","authored.lexical.namespace"]],
 ["group Parts",7,{kind:"geometrySet",sourceStatementIndex:4},["authored.statement.geometrySet.name","authored.lexical.geometrySet"]],
 ["G::*",1,{kind:"geometrySet",sourceStatementIndex:4},["authored.statement.geometrySet.namespace-wildcard"]],
 ["layout L {",7,{kind:"layout",sourceStatementIndex:5},["authored.statement.layout.name","authored.lexical.layout"]],
 ["place Parts",1,{kind:"place",sourceStatementIndex:6,placementIndex:0},["authored.statement.layout.placement"]],
 ["place Parts",7,{kind:"geometrySet",sourceStatementIndex:4},["authored.statement.place.group-reference"]],
 ["print P",6,{kind:"output",outputKind:"print",sourceStatementIndex:8},["authored.statement.print.name","authored.lexical.print"]],
 ["print P(layout:L",15,{kind:"layout",sourceStatementIndex:5},["authored.statement.print.layout"]],
 ["print P(layout:L,layers:[default]",27,{kind:"output",outputKind:"print",sourceStatementIndex:8},["authored.statement.print.layers"]],
 ["svg S",4,{kind:"output",outputKind:"svg",sourceStatementIndex:9},["authored.statement.svg.name","authored.lexical.svg"]],
 ["svg S(layout:L",13,{kind:"layout",sourceStatementIndex:5},["authored.statement.svg.layout"]],
 ["svg S(layout:L,layers:[default]",25,{kind:"output",outputKind:"svg",sourceStatementIndex:9},["authored.statement.svg.layers"]]
] as const;
const structuralContainerKind=(token:string)=>token==="namespace G"?"namespace":token==="group Parts"?"geometrySet":null;
const structuralNegativeLinks=new Set(structuralCases.flatMap(([token, , expected,roles])=>roles.flatMap(role=>[
  ...(structuralContainerKind(token)?[]:["canvasReveal"]),"sourceCopy",...(expected?[]:["outputReveal"])
].map(operation=>role+"/"+operation))));
const proveStructural=()=>{
 const {source,compiled,at}=view(["nui 1","namespace G {","line A=segment(start:(0,0),end:(10,0))","}","group Parts=G::*","layout L {","place Parts(at:(0,0))","}","print P(layout:L,layers:[default],paper:a4,orientation:portrait,overlap:0)","svg S(layout:L,layers:[default],margin:0)"]);
 for(const [token,offset,expected] of structuralCases){
  const position=at(token)+offset;
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
  const containerKind=structuralContainerKind(token);
  if(containerKind) {
    expect(canvas).toMatchObject({status:"resolved",target:{kind:"container-declaration",containerKind}});
    if(canvas.status!=="resolved")throw Error("Missing logical declaration");
    expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements:compiled.document!.elements})).toEqual({candidates:[],ownerCandidates:[]});
  } else expect(canvas).toEqual({status:"failed",reason:"no-target"});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([]);
  const result=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(!expected)expect(result).toEqual({status:"failed",reason:"no-target"});
  else expect(result).toMatchObject({status:"resolved",target:expected});
 }
};
const typedValueCases=[
 ["from:Alias","geometryValue","A","DrawAlias",["::Alias","Alias"]],
 ["from:Pure","geometryValue",null,"DrawPure",["::Pure","Pure"]],
 ["from:Points[1]","collectionIndex",null,"DrawIndexed",["::Points[1]","Points[1]"]],
 ["from:Rec.p","recordFieldValue","A","DrawRecord",["::Rec.p","Rec.p"]],
 ["Points.length","collectionValueLength",null,null,[]],
 ["Alias#x","sourceGeometryProperty","A",null,[]],
 ["Points[1]#x","geometryCollectionIndexProperty",null,null,[]],
 ["Pure#x","geometryValueProperty",null,null,[]],
 ["Rec.p#x","recordField","A",null,[]]
] as const;
const proveTypedValues=()=>{
 const {source,compiled,at}=view(["nui 1","point A=coordinate(x:2,y:3)","point B=coordinate(x:8,y:9)","const Alias:point=A","const Pure:point=coordinate(x:20,y:30)","const Points:point[]=[A,B]","record R(p:point)","const Rec:R=R(p:A)","point DrawAlias=offset(from:Alias,dx:1,dy:0)","point DrawPure=offset(from:Pure,dx:1,dy:0)","point DrawIndexed=offset(from:Points[1],dx:1,dy:0)","point DrawRecord=offset(from:Rec.p,dx:1,dy:0)","const Len:number=Points.length","const X:number=Alias#x","const IndexedX:number=Points[1]#x","const PureX:number=Pure#x","const RecordX:number=Rec.p#x"]);
 const elements=compiled.document!.elements;
 const id=(name:string|null)=>name===null?null:elements.find(row=>row.name===name)!.id;
 for(const [token,kind,provider,owner,choices] of typedValueCases){
   const position=at(token)+(token.startsWith("from:")?6:1);
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Expected exact typed owner "+token);
   expect(canvas.target.semantic.reference.target?.kind).toBe(kind);
   const projection=projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
   expect(projection.candidates).toEqual([id(provider)]);expect(projection.ownerCandidates).toEqual(owner===null?[]:[id(owner)]);
   const outputProjection=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
   const realized=id(provider)??id(owner);
   if(realized===null)expect(outputProjection).toEqual({status:"failed",reason:"no-runtime-target"});
   else expect(outputProjection).toMatchObject({status:"resolved",target:{runtimeElementIds:[realized]}});
   expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(choices);
 }
 const excludedTokens=["Points[2]","Points[0+1]","Points[Idx]"];
 for(const token of excludedTokens){
  const denied=view(["nui 1","point A=coordinate(x:0,y:0)","const Points:point[]=[A]","const Idx:number=0",
    "point Read=offset(from: "+token+",dx:1,dy:0)"]);
  expect(queryDslSourceGeometryReferenceCopy(denied.source,denied.compiled,denied.at(token)+1)).toEqual([]);
 }
 const numeric=view(["nui 1","point A=coordinate(x:0,y:0)","record R(p:point,n:number)","const Rec:R=R(p:A,n:0)","const N:number=Rec.n"]);
 expect(queryDslSourceGeometryReferenceCopy(numeric.source,numeric.compiled,numeric.at("Rec.n")+1)).toEqual([]);
 // Neither a pure immutable value nor an immutable alias is an independent
 // selectable drawable; the separately-authored backing/reader has an ID.
 expect(elements.some(element=>element.name==="Pure"||element.name==="Alias")).toBe(false);
};

const exportCases=[
 ["Alias:",1,"Edge",[],["authored.statement.moduleExportBlock.public-name","authored.module.moduleExportSlot","authored.exportEntryField.name"]],
 ["G::Edge",1,"Edge",["::G::Edge","G::Edge"],["authored.statement.moduleExportBlock.target-path","authored.exportEntryField.referenceOperand","authored.exportEntryField.moduleBodyPath","authored.exportEntryField.targetSegments","authored.module.moduleSource"]],
 ["Tip,",1,"Tip",["::Tip","Tip"],["authored.statement.moduleExportBlock.shorthand"]],
 ["const Pure",7,null,["::Pure","Pure"],["authored.statement.moduleExportBlock.direct-const"]],
 ["module M",7,null,[],["authored.statement.moduleDefinition.name","authored.lexical.moduleDefinition","authored.module.moduleDefinition"]]
] as const;
const exportNA=new Set(exportCases.flatMap(([token, ,provider,choices,roles])=>roles.flatMap(role=>["outputReveal",...(provider===null&&token!=="const Pure"?["canvasReveal"]:[]),...(provider===null&&choices.length===0?["sourceCopy"]:[])].map(op=>role+"/"+op))));
const explicitExportAliasNoCopyLinks=new Set(exportCases.filter(([token])=>token==="Alias:").flatMap(([, , , ,roles])=>roles.map(role=>role+"/sourceCopy")));
const proveExportOwners=()=>{
 const {source,compiled,at}=view(["nui 1","module M() {","namespace G {","line Edge=segment(start:(1,2),end:(10,2))","}","point Tip=coordinate(x:3,y:4)","const N:number=3","export { Alias: G::Edge, Tip, const Pure:point=coordinate(x:6,y:7), Size:N }","}","instance One=M()","layout L {","place One(at:(0,0))","}","svg S(layout:L,layers:[default])"]);
 const elements=compiled.document!.elements;
 for(const [token,offset,provider,choices] of exportCases){
   const position=at(token)+offset;
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
   if(token==="const Pure"){
    expect(canvas).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{exactOccurrence:"value-declaration"}}});
    if(canvas.status!=="resolved")throw Error("Missing const export declaration Reveal");
    const index=compiled.statements.findIndex(row=>row.kind==="typedDeclaration"&&row.name==="Pure");
    const id=compiled.statementMap!.statementIdByStatementIndex!.get(index);
    const instanceIndex=compiled.statements.findIndex(row=>row.kind==="moduleInstance"&&row.name==="One");
    expect(projectDslRevealImmutableGeometry({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toEqual({
      occurrence:{sourceStatementId:id,instancePath:[compiled.statementMap!.statementIdByStatementIndex!.get(instanceIndex)]},interfaceType:"point",displayName:"One::Pure"});
   }else if(provider===null)expect(canvas).toEqual({status:"failed",reason:"no-target"});
   else{
    expect(canvas).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{kind:"geometry-reference",exactOccurrence:"export-entry",reference:{target:{kind:"sourceGeometry"}}}}});
    if(canvas.status!=="resolved")throw Error("Missing exact export");
    const id=elements.find(row=>row.name===provider)!.id;
    expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toEqual({candidates:[id],ownerCandidates:[]});
   }
   expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position})).toEqual({status:"failed",reason:"no-target"});
   expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(choices);
 }
 const position=at("instance One")+9;
 const instance=elements.find(row=>row.name==="One")!;
 const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
 if(canvas.status!=="resolved"||output.status!=="resolved"||output.target.kind!=="group")throw Error("Missing exact module instance owner");
 expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([instance.id]);
 expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[instance.id]}});
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([]);
};
const extraStructuralRoles=["authored.module.moduleParameter","authored.moduleParameterField.name","authored.recordField.name"] as const;
const typedDeclarationRoles=["authored.statement.typedDeclaration.name","authored.lexical.typedDeclaration","authored.semantic.typed"] as const;
const groupOperandRoles=["authored.statement.geometrySet.member-reference","authored.statement.geometrySetApply.target"] as const;
const exactNoTargetLinks=new Set([
 ...extraStructuralRoles.flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op)),
 ...typedDeclarationRoles.map(role=>role+"/outputReveal"),
 ...groupOperandRoles.flatMap(role=>["canvasReveal","sourceCopy"].map(op=>role+"/"+op))
]);
const proveParameterAndTypedDeclaration=()=>{
 const {source,compiled,at}=view(["nui 1","point A=coordinate(x:2,y:3)","point B=coordinate(x:8,y:9)","module M(P:point, Ps:point[]) {","point C=offset(from:P,dx:1,dy:0)","const N:number=P#x","const Count:number=Ps.length","export { C }","}","instance One=M(P:A,Ps:[A,B])","instance Two=M(P:B,Ps:[B,A])","const X:number=One.C#x","const Alias:point=A","record R(p:point)"]);
 const elements=compiled.document!.elements;
 const id=(name:string)=>elements.find(row=>row.name===name)!.id;
 const providers=[id("A"),id("B")];
 const oneStatement=compiled.statementMap!.statementIdByStatementIndex!.get(9)!;
 const oneChild=elements.find(row=>row.name==="C"&&sourceOwnerForRuntimeElementId({...compiled,statementMap:compiled.statementMap!},row.id)?.origin?.instancePath[0]===oneStatement)!;
 expect(oneChild).toBeDefined();
 const cases=[
  ["from:P",5,"parameter",providers,["P"]],
  ["P#x",0,"parameterProperty",providers,[]],
  ["Ps.length",0,"collectionParameterLength",[null,null],[]],
  ["One.C#x",0,"deferredModuleExportProperty",[oneChild.id],[]]
 ] as const;
 for(const [token,offset,kind,expected,copy] of cases){
  const position=at(token)+offset;
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Expected parameter/public property "+token);
  expect(canvas.target.semantic.reference.target?.kind).toBe(kind);
  expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual(expected);
  const projection=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
  if(expected.every(id=>id===null))expect(projection).toEqual({status:"failed",reason:"no-runtime-target"});
  else expect(projection).toMatchObject({status:"resolved",target:{runtimeElementIds:expected}});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(copy);
 }
 for(const [token,copy] of [["P:point",[]],["Ps:point[]",[]],["p:point",[]],["Alias:point",["::Alias","Alias"]]] as const){
  const position=at(token);
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
  if(token==="Alias:point"){
    expect(canvas).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{exactOccurrence:"value-declaration"}}});
    if(canvas.status!=="resolved")throw Error("Missing alias const Reveal");
    const index=compiled.statements.findIndex(row=>row.kind==="typedDeclaration"&&row.name==="Alias");
    expect(projectDslRevealImmutableGeometry({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toEqual({
      occurrence:{sourceStatementId:compiled.statementMap!.statementIdByStatementIndex!.get(index),instancePath:[]},interfaceType:"point",displayName:"Alias"});
  }else expect(canvas).toEqual({status:"failed",reason:"no-target"});
  expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position})).toEqual({status:"failed",reason:"no-target"});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(copy);
 }
};
const proveGroupOperands=()=>{
 const {source,compiled,at}=view(["nui 1","namespace G {","point A=coordinate(x:2,y:3)","}","group Parts=[G::A]","apply Parts(layer:default)","layout L {","place Parts(at:(0,0))","}","svg S(layout:L,layers:[default])"]);
 const elements=compiled.document!.elements,id=elements.find(row=>row.name==="A")!.id;
 for(const [token,offset] of [["G::A",0],["apply Parts",6]] as const){
  const position=at(token)+offset;
  expect(queryDslCanvasRevealSourceTarget({source,compiled,position})).toEqual({status:"failed",reason:"no-target"});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([]);
  const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(output.status!=="resolved"||output.target.kind!=="geometrySet")throw Error("Missing geometry-set owner");
  expect(output.target).toMatchObject({kind:"geometrySet",sourceStatementIndex:4});
  expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[id]}});
 }
};
const generatedDeclarationRoles=["authored.statement.extract.name","authored.lexical.extract","authored.statement.extract.member-name","authored.statement.element.generated-member","authored.intervalPartField.name","authored.sourcePartField.name","authored.intervalPartField.left"] as const;
const generatedHeadNameNoCopyLinks=new Set(["authored.statement.extract.name/sourceCopy","authored.lexical.extract/sourceCopy"]);
const extraCopyGapLinks=new Set(["geometryTarget.geometryCarry","geometryTarget.geometryValueForBinder"].map(role=>role+"/sourceCopy"));
const proveGeneratedDeclarationAndInput=()=>{
 const {source,compiled,at}=view(["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point Mid=coordinate(x:25,y:0)","line L=segment(start:A,end:B)","extract Work(source:L,parts:[Lower:start..Mid,Upper:Mid..end])","transformCopy Other(startPoint:A,endPoint:B,parts:[Copy:L,Dot:A])","move L(from:A,to:Mid)"]);
 const elements=compiled.document!.elements;
 const id=(name:string)=>elements.find(row=>row.name===name)!.id;
 for(const [token,offset,target,kind,choices] of [
  ["extract Work",8,"Lower","statement-owner",[]],["Lower:",0,"Lower","semantic",["::Work.Lower","Work.Lower"]],
  ["Upper:",0,"Upper","semantic",["::Work.Upper","Work.Upper"]],["Upper:Mid",6,"Mid","semantic",["::Mid","Mid"]],
  ["transformCopy Other",14,"Copy","statement-owner",[]],["Copy:L",0,"Copy","semantic",["::Other.Copy","Other.Copy"]],
  ["Dot:A",0,"Dot","semantic",["::Other.Dot","Other.Dot"]],["move L",5,"L","none",["::L","L"]]
 ] as const){
  const position=at(token)+offset;
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position});
  if(kind==="none")expect(canvas).toEqual({status:"failed",reason:"no-target"});
  else{
    if(canvas.status!=="resolved")throw Error("Missing authored generated target "+token);
    expect(canvas.target.kind).toBe(kind);
    expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([id(target)]);
  }
  const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(output.status!=="resolved"||(output.target.kind!=="geometry"&&output.target.kind!=="semantic"))throw Error("Missing output generated owner "+token);
  expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[id(target)]}});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(choices);
 }

};
const proveConstructionInputOwners=()=>{
 const {source,compiled,at}=view(["nui 1","module M() {","point A=coordinate(x:2,y:3)","point B=offset(from:A,dx:5,dy:0)","point C=offset(from:B#input#from,dx:1,dy:0)","const N:number=B#input#dx","}","instance One=M()"]);
 const elements=compiled.document!.elements;
 const provider=elements.find(row=>row.name==="A")!.id;
 for(const [token,kind,expected] of [["B#input#from","constructionInput",[provider]],["B#input#dx","constructionInputScalarSlot",[null]]] as const){
  const position=at(token);
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing exact input target");
  expect(canvas.target.semantic.reference.target?.kind).toBe(kind);
  expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual(expected);
  const projection=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
  if(expected[0]===null)expect(projection).toEqual({status:"failed",reason:"no-runtime-target"});
  else expect(projection).toMatchObject({status:"resolved",target:{runtimeElementIds:expected}});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual(kind==="constructionInput"?[
   {text:"::B#input#from",kind:"full"},{text:"B#input#from",kind:"equivalent"}
  ]:[]);
 }
};
const proveInstanceView=()=>{
 const {source,compiled,at}=view(["nui 1","module P() {","point A=coordinate(x:2,y:3)","export { A }","}","module C(src: instance P) {","point B=offset(from:src.A,dx:1,dy:0)","const N:number=src.A#x","}","instance One=P()","instance Two=C(src:One)"]);
 const elements=compiled.document!.elements;
 const provider=elements.find(row=>row.name==="A")!.id;
 for(const [token,kind] of [["src.A,","instanceViewMember"],["src.A#x","instanceViewMemberProperty"]] as const){
  const position=at(token);
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing instance-view target");
  expect(canvas.target.semantic.reference.target?.kind).toBe(kind);
  expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([provider]);
  expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[provider]}});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual(kind==="instanceViewMember"?[{text:"src.A",kind:"full"}]:[]);
 }
};
const loopDeclarationRoles=["authored.lexical.carry","authored.carryField.name","authored.lexical.forGroup","authored.lexical.conditionalGroup"] as const;
const proveLoopAndScalarRoles=()=>{
 const {source,compiled,at}=view(["nui 1","point A=coordinate(x:0,y:0)","const B:point=A + (3,4)","line L=segment(start:(0,0),end:A)","if (true) {","point P=coordinate(x:1,y:2)","}","for i in range(min:0,max:1,step:1) carry Q:point=A {","point R=offset(from:Q,dx:1,dy:0)","next Q=R","}","const X:number=Q#x","record Seam(wide:number) {","const notch:number=self.wide+5","}"]);
 const elements=compiled.document!.elements;
 const id=(name:string)=>elements.find(row=>row.name===name)!.id;
 const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:{...compiled,document:compiled.document!,statementMap:compiled.statementMap!},evaluationLimitIndex:undefined}));
 for(const [token,offset,expected,kind] of [["if (true)",0,"ledger:4","conditionalGroup"],["for i",0,"ledger:7","forGroup"],["carry Q",6,"ledger:7","forGroup"]] as const){
  const position=at(token)+offset;
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(canvas.status!=="resolved"||output.status!=="resolved"||output.target.kind!=="group")throw Error("Missing structural loop/conditional owner");
  expect(elements.find(row=>row.id===expected)?.type).toBe(kind);
  expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([expected]);
  expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[expected]}});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([]);
  const candidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:expected,canvasEligibleElementIds:new Set([expected]),singleCanvasCopy:true,stagedAuthoredMembers:true});
  expect(canvasReferenceCopyLeavesForCandidate(candidate,true)).toEqual([]);
 }
 const position=at("A +");
 const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
 if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing scalar point offset");
 expect(canvas.target.semantic.reference.target).toMatchObject({kind:"sourceGeometry",statementIndex:1});
 expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([id("A")]);
 expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[id("A")]}});
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(["::A","A"]);
 const recordPos=at("notch:number");
 expect(queryDslCanvasRevealSourceTarget({source,compiled,position:recordPos})).toEqual({status:"failed",reason:"no-target"});
 expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position:recordPos})).toEqual({status:"failed",reason:"no-target"});
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,recordPos)).toEqual([]);
 const literal=at("(0,0),");
 const literalCanvas=queryDslCanvasRevealSourceTarget({source,compiled,position:literal}),literalOutput=queryDslOutputPreviewRevealSourceTarget({source,compiled,position:literal});
 if(literalCanvas.status!=="resolved"||literalCanvas.target.kind!=="statement-owner"||literalOutput.status!=="resolved"||literalOutput.target.kind!=="geometry")throw Error("Missing literal fallback");
 expect(projectDslRevealRuntimeTarget({target:literalCanvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([id("L")]);
 expect(projectDslOutputPreviewRevealRuntimeTarget({target:literalOutput.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[id("L")]}});
 expect(queryDslSourceGeometryReferenceCopy(source,compiled,literal)).toEqual([]);
};
const proveDeferredAndIterationRoles=()=>{
 const fixtures=[
  {lines:["nui 1","module M() {","const Ps:point[]=[(1,2),(3,4)]","export { Ps }","}","instance One=M()","const X:number=One.Ps.length"],cases:[["One.Ps.length",0,"deferredModuleCollectionExportLength",null]]},
  {lines:["nui 1","module M(items:point[]) {","for Item in items {","const Alias:point=Item","point Work=offset(from:Alias,dx:1,dy:0)","const X:number=Item#x","}","}","point A=coordinate(x:2,y:3)","point B=coordinate(x:8,y:9)","instance One=M(items:[A,B])"],cases:[["=Item",1,"geometryValueForBinder",null],["Item#x",0,"geometryValueForBinder",null]]},
  {lines:["nui 1","point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) carry P:point=A {","point B=offset(from:P,dx:1,dy:0)","next P=B","}","point C=offset(from:P,dx:1,dy:0)","const N:number=P#x"],cases:[["from:P",5,"geometryCarry","B"],["P#x",0,"geometryCarry",null]]},
  {lines:["nui 1","point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}","point C=offset(from:Mark[1]#end,dx:1,dy:0)","const N:number=Mark[1]#length"],cases:[["Mark[1]#end",0,"forGroupOccurrence","C"],["Mark[1]#length",0,"forGroupOccurrenceProperty",null]]}
 ] as const;
 for(const {lines,cases} of fixtures){
  const {source,compiled,at}=view([...lines]),elements=compiled.document!.elements;
  for(const [token,offset,kind,owner] of cases){
   const position=at(token)+offset;
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   if(canvas.status!=="resolved"||canvas.target.kind!=="semantic"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing deferred typed reference "+token);
   expect(canvas.target.semantic.reference.target?.kind).toBe(kind);
   const expected=owner===null?undefined:elements.find(row=>row.name===owner)!.id;
   expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toEqual({candidates:[null],ownerCandidates:expected===undefined?[]:[expected]});
   const projection=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
   if(expected===undefined)expect(projection).toEqual({status:"failed",reason:"no-runtime-target"});
   else expect(projection).toMatchObject({status:"resolved",target:{runtimeElementIds:[expected]}});
   expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(kind==="forGroupOccurrence"?["::Mark[1]#end","Mark[1]#end","::Mark[1]"]:[]);
  }
 }
};
const proveImmutableOverlayIdentity=()=>{
 const occurrence:GeometryValueOccurrence={sourceStatementId:"value",instancePath:["instance"],mappedMemberIndex:1,runtimeGeneration:2};
 const key=geometryValueOccurrenceKey(occurrence);
 const value={kind:"line",start:{x:1,y:2},end:{x:11,y:2},length:10,startAngleDeg:null,endAngleDeg:null,startTangentAngleDeg:null,endTangentAngleDeg:null} as const;
 const base=emptyEvaluationResult([]);
 const entry={occurrence,value};
 const evaluation={...base,computedGeometryValues:new Map([[key,entry]])};
 expect(currentImmutableRevealGeometry(evaluation,{occurrence,interfaceType:"line"})).toEqual({kind:"path",segments:[{kind:"line",start:value.start,end:value.end}]});
 for(const mutation of [{sourceStatementId:"other"},{instancePath:["other"]},{mappedMemberIndex:0},{runtimeGeneration:1}] as const){
  const other={...occurrence,...mutation};
  expect(geometryValueOccurrenceKey(other)).not.toBe(key);
  expect(currentImmutableRevealGeometry(evaluation,{occurrence:other,interfaceType:"line"})).toBeNull();
  expect(currentImmutableRevealGeometry({...base,computedGeometryValues:new Map([[key,{...entry,occurrence:other}]])},{occurrence,interfaceType:"line"})).toBeNull();
 }
};
const mutationTypes=["edge","extendTrim","move","symmetricMove","pathReverse"] as const;
const absentRuntimeKinds=[...mutationTypes,"copyLine","group"] as const;
const absentRuntimeLinks=new Set(absentRuntimeKinds.flatMap(kind=>["canvasReveal","outputReveal","canvasCopy"].map(op=>"cadElement."+kind+"/"+op)));
const proveNonDrawableRuntimeRoles=()=>{
 const mutationCases=[
  ["edge [A#end,B#start](index:0)","edge","edge",false],
  ["extend A#end(to:(15,0))","extend","extendTrim",true],
  ["move [A,B](from:(0,0),to:(1,0))","move","move",false],
  ["mirrorMove [A,B](axis1:(0,0),axis2:(0,1))","mirrorMove","symmetricMove",false],
  ["reverse A()","reverse","pathReverse",true]
 ] as const;
 for(const [form,recipe,kind,single] of mutationCases){
  const {source,compiled,at}=view(["nui 1","line A=segment(start:(0,0),end:(10,0))","line B=segment(start:(10,-10),end:(10,10))",form]);
  const elements=compiled.document!.elements;
  expect(elements.map(row=>row.type)).toEqual(["line","line"]);
  expect(elements.some(row=>row.type===kind)).toBe(false);
  expect(compiled.document!.transformationRecipes?.map(row=>row.construction)).toEqual([recipe]);
  const pos=at(form)+form.indexOf(" ")+1;
  expect(queryDslCanvasRevealSourceTarget({source,compiled,position:pos})).toEqual({status:"failed",reason:"no-target"});
  const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position:pos});
  if(single){
   if(output.status!=="resolved"||output.target.kind!=="geometry")throw Error("Missing existing target-owner fallback");
   expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[elements[0]!.id]}});
  }else expect(output).toEqual({status:"failed",reason:"no-target"});
  const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:{...compiled,document:compiled.document!,statementMap:compiled.statementMap!},evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  expect([...evaluation.computedGeometry.keys()]).toEqual(elements.map(row=>row.id));
 }
 // CopyLine is exclusively an editor draft. Committed named parts are
 // materialized paths, not a synthetic drawable for the draft container.
 expect(constructionForElementType("copyLine")).toMatchObject({elementType:"copyLine",construction:"transformCopy"});
 expect(allConstructionSpecs().some(spec=>spec.elementType==="copyLine")).toBe(false);
 const copied=view(["nui 1","point A=coordinate(x:1,y:2)","line L=segment(start:(0,0),end:(5,0))","transformCopy Work(startPoint:A,parts:[Part:L])"]);
 expect(copied.compiled.document!.elements.map(row=>row.type)).toEqual(["freePoint","line","materializedPath"]);
 // Runtime Group is a retired drawing container. Current group is a pure
 // geometry set and namespace is a pure lexical container.
 const old="nui 1\ngroup Old {\npoint A=coordinate(x:1,y:2)\n}";
 expect(compileDslDocument(old).diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code:"namespace-group-block-retired"})]));
 const modern=view(["nui 1","namespace Current {","point A=coordinate(x:1,y:2)","}","group Pieces=Current::*"]);
 expect(modern.compiled.document!.elements.map(row=>row.type)).toEqual(["freePoint"]);
};
const proveMirrorAndInstanceSelection=()=>{
 for(const [lines,token,kind] of [
  [["nui 1","line A=segment(start:(1,2),end:(10,2))","line Mirror=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[A])"],"Mirror=","symmetricCopyLine"],
  [["nui 1","module M() {","point A=coordinate(x:2,y:3)","}","instance One=M()"],"One=","moduleInstance"]
 ] as const){
  const {source,compiled,at}=view([...lines]),elements=compiled.document!.elements;
  const selected=elements.find(row=>row.type===kind)!;
  expect(selected).toBeDefined();
  const evaluation=evaluateElements(elements,buildEvaluationOptions({compiledDocument:{...compiled,document:compiled.document!,statementMap:compiled.statementMap!},evaluationLimitIndex:undefined}));
  expect(evaluation.errors).toEqual([]);
  const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position:at(token)}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position:at(token)});
  if(canvas.status!=="resolved"||output.status!=="resolved"||(output.target.kind!=="group"&&output.target.kind!=="geometry"))throw Error("Missing existing container/preview reveal");
  expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([selected.id]);
  expect(projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime})).toMatchObject({status:"resolved",target:{runtimeElementIds:[selected.id]}});
  const candidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:selected.id,canvasEligibleElementIds:new Set([selected.id]),stagedAuthoredMembers:true,singleCanvasCopy:true});
  expect(canvasReferenceCopyLeavesForCandidate(candidate,true)).toEqual([]);
 }
};
const semanticRoleProofs=[
 {id:"retired-runtime-roles",roles:[...absentRuntimeLinks],run:proveNonDrawableRuntimeRoles},
 {id:"mirror-and-instance-selection",roles:[...["canvasReveal","outputReveal","canvasCopy"].map(op=>"cadElement.symmetricCopyLine/"+op),"cadElement.moduleInstance/canvasCopy"],run:proveMirrorAndInstanceSelection},
 {id:"deferred-iteration-roles",roles:[
  ...["geometryCarry","forGroupOccurrence","geometryValueForBinder"].flatMap(kind=>["canvasReveal","outputReveal","sourceCopy"].map(op=>"geometryTarget."+kind+"/"+op)),
  ...["geometryCarry","forGroupOccurrenceProperty","geometryValueForBinder","deferredModuleCollectionExportLength"].flatMap(kind=>["canvasReveal","outputReveal"].map(op=>"propertyTarget."+kind+"/"+op))],run:proveDeferredAndIterationRoles},
 {id:"immutable-overlay-identity",roles:Object.keys(immutableOccurrenceFields).map(key=>"immutableOccurrenceField."+key+"/canvasReveal"),run:proveImmutableOverlayIdentity},
 {id:"instance-view-owner",roles:[...["canvasReveal","outputReveal","sourceCopy"].map(op=>"geometryTarget.instanceViewMember/"+op),...["canvasReveal","outputReveal"].map(op=>"propertyTarget.instanceViewMemberProperty/"+op)],run:proveInstanceView},
 {id:"loop-and-scalar-roles",roles:[
  ...[...loopDeclarationRoles,"authored.scalar.pointOffset.point","authored.statement.recordComputedField.name","referenceRole.coordinatePoint"].flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op)),
  ...["cadElement.forGroup","cadElement.conditionalGroup"].flatMap(role=>["canvasReveal","outputReveal","canvasCopy"].map(op=>role+"/"+op))],run:proveLoopAndScalarRoles},
 {id:"generated-declaration-and-target",roles:[...generatedDeclarationRoles,"authored.statement.transformation.target"].flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op)),run:proveGeneratedDeclarationAndInput},
 {id:"construction-input-owners",roles:[...["canvasReveal","outputReveal","sourceCopy"].map(op=>"geometryTarget.constructionInput/"+op),...["canvasReveal","outputReveal"].map(op=>"propertyTarget.constructionInputScalarSlot/"+op)],run:proveConstructionInputOwners},
 {id:"parameter-and-typed-declaration",roles:[
  ...[...extraStructuralRoles,...typedDeclarationRoles,"geometryTarget.parameter"].flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op)),
  ...["parameterProperty","collectionParameterLength","deferredModuleExportProperty"].flatMap(kind=>["canvasReveal","outputReveal"].map(op=>"propertyTarget."+kind+"/"+op))
 ],run:proveParameterAndTypedDeclaration},
 {id:"group-operands",roles:groupOperandRoles.flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op)),run:proveGroupOperands},
 {id:"module-export-owner",roles:[...exportCases.flatMap(([, , , ,roles])=>roles.flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op))),
  ...["authored.statement.moduleInstance.name","authored.lexical.moduleInstance","authored.module.moduleInstance"].flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(op=>role+"/"+op)),
  "cadElement.moduleInstance/canvasReveal","cadElement.moduleInstance/outputReveal"],run:proveExportOwners},
 {id:"typed-value-owners",roles:[...["geometryValue","collectionIndex","recordFieldValue"].flatMap(kind=>["canvasReveal","outputReveal","sourceCopy"].map(op=>"geometryTarget."+kind+"/"+op)),
  ...["collectionValueLength","sourceGeometryProperty","geometryCollectionIndexProperty","geometryValueProperty","recordField"].flatMap(kind=>["canvasReveal","outputReveal"].map(op=>"propertyTarget."+kind+"/"+op)),
  ...operations.map(op=>"condition.immutableValue/"+op),"outputSourceTarget.semantic/outputReveal"],run:proveTypedValues},
 {id:"derived-point-operand",roles:["referenceRole.derivedPoint/canvasReveal","referenceRole.derivedPoint/outputReveal","referenceRole.derivedPoint/sourceCopy"],run:async()=>{for(const saved of [false,true])await proveRevealCopyConstructionRole({form:"point Work=offset(from:L#end,dx:3,dy:2)",key:"from",token:"L#end",saved});}},
 {id:"structural-output",roles:[...new Set(["canvasTarget.container-declaration/canvasReveal",...structuralCases.flatMap(([, , ,roles])=>roles.flatMap(role=>["canvasReveal","outputReveal","sourceCopy"].map(operation=>role+"/"+operation))),...["geometrySet","layout","output","place"].map(kind=>"outputSourceTarget."+kind+"/outputReveal")])],run:proveStructural},
 {id:"named-module-label",roles:["authored.statement.moduleInstance.argument-label","authored.moduleArgumentField.label"].flatMap(role=>["canvasReveal","sourceCopy"].map(operation=>role+"/"+operation)),run:async()=>{await proveRevealCopyNamedModuleLabel(false);await proveRevealCopyNamedModuleLabel(true);}},
 {id:"named-builtin-label",roles:["authored.scalar.call.named-label/sourceCopy","authored.namedArgField.name/sourceCopy"],run:async()=>{await proveRevealCopyNamedBuiltinLabel(false);await proveRevealCopyNamedBuiltinLabel(true);}},
 {id:"geometry-property-owner",roles:["authored.scalar.geometryProperty.geometry-owner","authored.scalar.geometryProperty.property","propertyTarget.sourceGeometryProperty","authoredTarget.geometry-property","authored.typed.geometryProperty.geometry-owner","authored.typed.geometryProperty.property"].flatMap(role=>["canvasReveal","outputReveal"].map(operation=>role+"/"+operation)),run:async()=>{await proveRevealCopyGeometryProperty(false);await proveRevealCopyGeometryProperty(true);}}
];
const builtinRoleProofs=revealCopyBuiltinCases.map(([name,ordinal,form,token])=>{
  const role="builtin."+name+".0."+ordinal,rowId="authored."+role;
  return {id:role,roles:["canvasReveal","outputReveal","sourceCopy"].map(operation=>rowId+"/"+operation),
    run:async()=>{await proveRevealCopyBuiltinRole({form,token,saved:false});await proveRevealCopyBuiltinRole({form,token,saved:true});}};
});
const declarationRoleProofs=revealCopyDeclarationCases.map(([category,form,geometryCopy,elementType,computedKind])=>{
  const rowId="declarationCategory."+category;
  return {id:"declaration:"+category,roles:[
    ...["canvasReveal","outputReveal","sourceCopy"].map(operation=>rowId+"/"+operation),
    ...["canvasReveal","outputReveal","canvasCopy"].map(operation=>"cadElement."+elementType+"/"+operation),
    ...["canvasReveal","outputReveal","canvasCopy"].map(operation=>"computed."+computedKind+"/"+operation),
    ...["authored.statement.element.name","authored.lexical.geometry","authored.semantic.element"].flatMap(alias=>["canvasReveal","outputReveal","sourceCopy"].map(operation=>alias+"/"+operation)),
    "canvasTarget.statement-owner/canvasReveal","outputSourceTarget.geometry/outputReveal"
  ],geometryCopy,
    run:async()=>{await proveRevealCopyDeclarationRole({form,geometryCopy,elementType,computedKind,saved:false});await proveRevealCopyDeclarationRole({form,geometryCopy,elementType,computedKind,saved:true});}};
});
const runtimeConstructionProofs=revealCopyRuntimeConstructionCases.map(([elementType,computedKind,form])=>({
 id:"runtime-construction:"+elementType,roles:[...["canvasReveal","outputReveal","canvasCopy"].flatMap(operation=>["cadElement."+elementType+"/"+operation,"computed."+computedKind+"/"+operation])],
 run:async()=>{await proveRevealCopyDeclarationRole({form,geometryCopy:true,elementType,computedKind,saved:false});await proveRevealCopyDeclarationRole({form,geometryCopy:true,elementType,computedKind,saved:true});}
}));
const immutableRuntimeProofs=revealCopyImmutableCases.map(([kind,type,construction])=>({id:"immutable-runtime:"+kind,roles:["canvasReveal","outputReveal"].map(op=>"immutableComputed."+kind+"/"+op),run:async()=>{for(const saved of [false,true])await proveRevealCopyImmutableRole({kind,type,construction,saved});}}));
const declarationNonGeometryLinks=new Set(declarationRoleProofs.filter(proof=>!proof.geometryCopy).flatMap(proof=>proof.roles.filter(role=>(role.startsWith("declarationCategory.")||role.startsWith("cadElement.")||role.startsWith("computed."))&&(role.endsWith("/sourceCopy")||role.endsWith("/canvasCopy")))));
const constructionRoleLinks=new Map<string,string[]>();
for(const proof of [...constructionRoleProofs,...structuredRoleProofs,...generatedHeadProofs,...semanticRoleProofs,...builtinRoleProofs,...declarationRoleProofs,...runtimeConstructionProofs,...immutableRuntimeProofs])for(const role of proof.roles){
  const linked=constructionRoleLinks.get(role)??[];
  linked.push(proof.id);constructionRoleLinks.set(role,linked);
}
const provedStageLinks:Record<string,string>={
 "condition.partialVisibility/outputReveal":"private-layer-placement","condition.partialVisibility/sourceCopy":"private-layer-placement","condition.privateMember/canvasReveal":"private-layer-placement","condition.privateMember/outputReveal":"private-layer-placement",
 "canvasCopyIdentityField.generated/canvasCopy":"generated-copy-shape",
 ...Object.fromEntries(["canvasReveal","outputReveal","sourceCopy"].map(operation=>["condition.staleSource/"+operation,"stale-current-source"])),
 "condition.partialVisibility/canvasReveal":"canvas-projected-presentation",
 "revealDegradation.partial-targets/canvasReveal":"canvas-projected-presentation",
 "revealDegradation.owner-fallback/canvasReveal":"canvas-projected-presentation",
 "revealOmission.hidden/canvasReveal":"canvas-projected-presentation",
 "revealOmission.disabled/canvasReveal":"canvas-projected-presentation",
 "revealOmission.runtime-target-unavailable/canvasReveal":"canvas-projected-presentation",
 "outputRuntimeTarget.group/outputReveal":"root-instance-placement",
 "outputSourceTarget.group/outputReveal":"root-instance-placement",
 ...Object.fromEntries(["canvasReveal","outputReveal","sourceCopy"].flatMap(operation=>[
  ["condition.savedGraph/"+operation,"saved-endpoint-authority"],
  ["condition.multipleInstances/"+operation,"saved-endpoint-authority"],
  ["geometryTarget.deferredModuleExport/"+operation,"saved-endpoint-authority"],
  ["condition.staleDependency/"+operation,"stale-saved-authority"]
 ]))
};
const ledger=[...authoredRows,...semanticRows,...conditionRows,...baselineRows].map(row=>({
  ...row,operations:Object.fromEntries(operations.map(operation=>{
    const link=row.id+"/"+operation,proofs=constructionRoleLinks.get(link)??[],proof=proofs[0];
    const partial=[...new Set([...[partialLinks[link],stage45PartialLinks[link],stage6PartialLinks[link],stage6ExtraLinks[link],generatedShapePartialLinks[link],registeredHostLinks[link],registeredSourceHostLinks[link],lifecycleHostLinks[link]].filter((value):value is string=>!!value),...(integratedPartialLinks[link]?[integratedPartialLinks[link]]:[]),...(retiredMutationLinks[link]?[retiredMutationLinks[link]]:[]),...proofs.slice(1)])];
    if(provedStageLinks[link])return[operation,{...proved(provedStageLinks[link]!,"Exact current source/graph authority or corresponding runtime presentation proof, with independent scoped controls."),partialEvidence:partial.filter(value=>value!==provedStageLinks[link])}];
    if(lifecycleHostLinks[link])return[operation,{status:"registered-proof",evidence:"registered-lifecycle-host",reason:"Actual registered lifecycle controls; no stale focus or clipboard write. Execution required by full Node CI.",partialEvidence:[...new Set([...(proof?[proof]:[]),...partial])].filter(value=>value!=="registered-lifecycle-host")}];
    if(registeredSourceHostLinks[link]&&!integratedCompleteLinks.has(link))return[operation,{status:"registered-proof",evidence:"registered-source-host",reason:"Exact registered Source command lifecycle and clipboard controls, execution required in full Node CI.",partialEvidence:[...new Set([...(proof?[proof]:[]),...partial])].filter(value=>value!=="registered-source-host")}];
    if(registeredHostCompleteLinks.has(link)&&!integratedCompleteLinks.has(link))return[operation,{status:"registered-proof",evidence:"registered-canvas-host",reason:"Actual required Host case registration and matching independent control; execution required by full Node CI.",partialEvidence:partial.filter(value=>value!=="registered-canvas-host")}];
    if(integratedCompleteLinks.has(link))return[operation,{...proved("combined-real-runtime","Exact combined saved/local real runtime fixture, distinct authored owner, placement and legal reference as applicable."),partialEvidence:partial.filter(value=>value!=="combined-real-runtime")}];
    if(proof&&absentRuntimeLinks.has(link))return[operation,{...na("No independent current authored runtime drawable; the recipe target or committed materialized part owns the operation."),partialEvidence:[proof,...partial]}];
    if(proof&&(structuralNegativeLinks.has(link)||exactNoTargetLinks.has(link)||link.startsWith("authored.statement.recordComputedField.name/")||link==="referenceRole.coordinatePoint/sourceCopy"||loopDeclarationRoles.some(role=>link===role+"/sourceCopy")||exportNA.has(link)||link==="condition.immutableValue/canvasCopy"||["authored.statement.moduleInstance.name/sourceCopy","authored.lexical.moduleInstance/sourceCopy","authored.module.moduleInstance/sourceCopy"].includes(link)))return[operation,{...na("Structural or output declaration has no independent geometry target in this operation."),partialEvidence:[proof,...partial]}];
    if(proof&&generatedHeadNameNoCopyLinks.has(link))return[operation,{...na("A generated head is not a named part geometry, even when it has one part."),partialEvidence:[proof,...partial]}];
    if(proof&&explicitExportAliasNoCopyLinks.has(link))return[operation,{...na("An explicit public export name is not a geometry reference inside its defining Module."),partialEvidence:[proof,...partial]}];
    if(proof&&extraCopyGapLinks.has(link))return[operation,{status:"known-unsupported",issue:3027,evidence:proof,reason:"Pre-existing Source Copy gap reproduced on protected main; Reveal remains classified separately.",...(partial.length?{partialEvidence:partial}:{})}];
    if(proof&&declarationNonGeometryLinks.has(link))return[operation,{...na("Non-geometric presentation element: the actual registered source/selected reference proof must return no copyable geometry."),partialEvidence:[proof,...partial]}];
    if(proof)return[operation,{...proved(proof,
      (row.id==="authored.argument.line.polyline.points"||row.id==="authored.generated.extract.source")&&operation==="canvasReveal"
        ?"Existing containing-owner fallback for this operand, not a fabricated target Reveal."
        :"Exact authored operand, distinct runtime or output owner, and legal scoped spelling as applicable; local and saved graph witnesses. Other scope conditions are separately classified."),...(partial.length?{partialEvidence:partial}:{})}];
    return[operation,{...row.operations[operation],...(partial.length?{partialEvidence:partial}:{})}];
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
const verifyLedger=(inventory:readonly {id:string;shape:string}[],rows:readonly Row[],evidence:ReadonlyMap<string,ReadonlySet<string>>,complete=false)=>{
  const byId=new Map(rows.map(row=>[row.id,row]));if(byId.size!==rows.length)throw Error("duplicate role");
  for(const required of inventory){
    const row=byId.get(required.id);if(!row||row.shape!==required.shape)throw Error("unclassified/changed role "+required.id);
    for(const operation of operations){
      const disposition=row.operations[operation];
      if(!disposition||!disposition.reason.trim())throw Error("missing disposition "+required.id+" "+operation);
      if(disposition.status==="migration-needed"&&disposition.issue!==2947)throw Error("untracked migration "+required.id);
      if(complete&&disposition.status==="migration-needed")throw Error("remaining migration "+required.id+" "+operation);
      for(const proof of [disposition.status==="existing-proof"||disposition.status==="known-unsupported"||disposition.status==="registered-proof"?disposition.evidence:undefined,...disposition.partialEvidence??[]]){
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
    if(!cell||!(((cell.status==="existing-proof"||cell.status==="known-unsupported"||cell.status==="registered-proof")&&cell.evidence===proof)||cell.partialEvidence?.includes(proof)))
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
const proveStaleCurrentSource=()=>{
  const {source,compiled,at}=view(["nui 1","point A=coordinate(x:2,y:3)","point B=offset(from:A,dx:5,dy:0)"]);
  const position=at("from:A")+5;
  expect(queryDslCanvasRevealSourceTarget({source,compiled,position})).toMatchObject({status:"resolved",target:{kind:"semantic",semantic:{reference:{source:"A",target:{kind:"sourceGeometry",statementIndex:1}}}}});
  expect(queryDslOutputPreviewRevealSourceTarget({source,compiled,position})).toMatchObject({status:"resolved",target:{kind:"semantic"}});
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,position)).toEqual([{text:"::A",kind:"full"},{text:"A",kind:"equivalent"}]);
  for(const stale of [{...source,sourceRevision:source.sourceRevision+1},{...source,normalizedSource:source.normalizedSource.replace("from:A","from:B")}]){
    expect(queryDslCanvasRevealSourceTarget({source:stale,compiled,position})).toEqual({status:"failed",reason:"source-mismatch"});
    expect(queryDslOutputPreviewRevealSourceTarget({source:stale,compiled,position})).toEqual({status:"failed",reason:"source-mismatch"});
    expect(queryDslSourceGeometryReferenceCopy(stale,compiled,position)).toEqual([]);
  }
};
const proofCases=[
  {id:"private-layer-placement",roles:["condition.partialVisibility/outputReveal","condition.partialVisibility/sourceCopy","condition.privateMember/canvasReveal","condition.privateMember/outputReveal"],run:provePrivateAndLayerPlacement},
  {id:"registered-lifecycle-host",roles:lifecycleHostRoles,run:verifyRevealLifecycleHostRegistration},
  {id:"registered-source-host",roles:registeredSourceHostRoles,run:()=>verifyRevealCopySourceHostRegistration()},
  {id:"stale-current-source",roles:["canvasReveal","outputReveal","sourceCopy"].map(op=>"condition.staleSource/"+op),run:proveStaleCurrentSource},
  {id:"retained-root-public-copy",roles:["condition.savedGraph/sourceCopy","geometryTarget.deferredModuleExport/sourceCopy"],run:proveRetainedRootPublicCopy},
  {id:"builtin-endpoint-copy",roles:["authored.builtin.lineAngle.0.0/sourceCopy","authored.builtin.lineAngle.0.1/sourceCopy","condition.endpoint/sourceCopy"],run:proveBuiltinEndpointCopy},
  {id:"registered-canvas-host",roles:registeredHostRoles,run:()=>verifyRevealCopyHostRegistration()},
  {id:"generated-copy-shape",roles:["canvasCopyIdentityField.generated/canvasCopy","canvasCopyGeneratedField.templateElementId/canvasCopy","canvasCopyGeneratedField.ordinal/canvasCopy","canvasCopyGeneratedField.occurrencePath/canvasCopy","canvasCopyGeneratedField.sourceStatementId/canvasCopy","canvasCopyGeneratedField.sourceDocumentId/canvasCopy","canvasCopyGeneratedField.evaluationRequestRevision/canvasCopy","canvasCopyGeneratedField.sourceRevision/canvasCopy"],run:proveGeneratedCopyShape},
  {id:"public-copy-identity",roles:["condition.savedGraph/sourceCopy","geometryTarget.deferredModuleExport/sourceCopy"],run:provePublicCopyIdentity},
  {id:"canvas-projected-presentation",roles:["condition.partialVisibility/canvasReveal","revealDegradation.partial-targets/canvasReveal","revealDegradation.owner-fallback/canvasReveal","revealOmission.hidden/canvasReveal","revealOmission.disabled/canvasReveal","revealOmission.runtime-target-unavailable/canvasReveal"],run:proveProjectedCanvasPresentation},
  {id:"root-instance-placement",roles:["condition.unplaced/outputReveal","condition.multiplePlacements/outputReveal","outputRuntimeTarget.group/outputReveal","outputSourceTarget.group/outputReveal"],run:proveRootInstancePlacement},
  {id:"retired-mutation-syntax",roles:authoredInventory().filter(row=>row.id.startsWith("argument.mutation.")).flatMap(row=>["canvasReveal","outputReveal","sourceCopy"].map(operation=>"authored."+row.id+"/"+operation)),run:()=>{for(const [,form] of retiredMutationForms){
    expect(parseDslCallStatement(form).diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code:"malformed-transformation-target"})]));
  }}},
  {id:"combined-real-runtime",roles:[...["rootVsExample","generatedPart","endpoint","processingStage","savedGraph","multipleInstances","importedGeneratedPublicCopy"].flatMap(condition=>operations.map(operation=>"condition."+condition+"/"+operation)),"condition.multiplePlacements/outputReveal","condition.unplaced/outputReveal","outputRuntimeTarget.geometry/outputReveal"],run:async()=>{await proveIntegratedRevealCopy();await proveSavedGeneratedPublicCopy();}},
  {id:"generated-runtime-stage",roles:["condition.generatedPart/canvasReveal","condition.processingStage/canvasReveal",
    "cadElement.materializedPath/canvasReveal","computed.offsetLine/canvasReveal"],run:proveGeneratedRuntimeStageOwnership},
  {id:"canvas-endpoint",roles:["baseline.canvasOperand/canvasReveal",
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
  {id:"source-copy",roles:["baseline.sourceCopy/sourceCopy","geometryTarget.sourceGeometry/sourceCopy",
    "referenceRole.derivedPoint/sourceCopy","authoredTarget.geometry-reference/sourceCopy","condition.endpoint/sourceCopy","authored.scalar.geometryProperty.property/sourceCopy"],run:()=>{
    const {source,compiled,at}=view(["nui 1","namespace Body {","line L=segment(start:(0,0),end:(10,0))","point P=offset(from:L#end,dx:1,dy:0)","const Size:number=L#length","}"]);
    expect(queryDslSourceGeometryReferenceCopy(source,compiled,at("L#end")+1)).toEqual([
      {text:"::Body::L#end",kind:"full"},{text:"Body::L#end",kind:"equivalent"},{text:"L#end",kind:"equivalent"},{text:"::Body::L",kind:"whole"}]);
    const body=compiled.sourceSemanticAnalysis?.rootGeometryReferencesByStatementId.get(compiled.statementMap!.statementIdByStatementIndex!.get(3)!);
    expect(body?.some(site=>site.reference.role==="derivedPoint"&&site.reference.target?.kind==="sourceGeometry"&&site.reference.source==="L#end")).toBe(true);
    expect(queryDslSourceGeometryReferenceCopy(source,compiled,at("#length")+2)).toEqual([]);
  }},
  {id:"canvas-copy",roles:["baseline.canvasCopy/canvasCopy","condition.rootVsExample/canvasCopy"],run:()=>{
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
  // Each independent witness gets the ordinary per-test budget and its own
  // failure name. Successful execution produces the same exact role receipt;
  // the final suite hook validates all receipts without relying on test order.
  const verified=new Map<string,ReadonlySet<string>>();
  const witnesses=[
    ...proofCases,...constructionRoleProofs,...structuredRoleProofs,...generatedHeadProofs,...semanticRoleProofs,...builtinRoleProofs,...declarationRoleProofs,...runtimeConstructionProofs,...immutableRuntimeProofs,
    {id:"saved-endpoint-authority",roles:["condition.savedGraph/canvasReveal","condition.savedGraph/outputReveal","condition.savedGraph/sourceCopy",
      "condition.multipleInstances/canvasReveal","condition.multipleInstances/outputReveal","condition.multipleInstances/sourceCopy",
      "geometryTarget.deferredModuleExport/canvasReveal","geometryTarget.deferredModuleExport/outputReveal","geometryTarget.deferredModuleExport/sourceCopy"],run:proveSavedEndpointSourceAuthority},
    {id:"stale-saved-authority",roles:["condition.staleDependency/canvasReveal","condition.staleDependency/outputReveal","condition.staleDependency/sourceCopy"],run:proveStaleSavedSourceAuthority}
  ];
  it("checks independent construction, builtin and declaration census",()=>{
    verifyRevealCopyConstructionRoleCensus();
    const expectedGeometryBuiltins=authoredInventory().filter(row=>row.id.startsWith("builtin.")&&["point","line","path","geometryEndpoint"].includes(row.shape)).map(row=>row.id).sort();
    expect(builtinRoleProofs.map(proof=>proof.id).sort()).toEqual(expectedGeometryBuiltins);
    expect(declarationRoleProofs.map(proof=>proof.id).sort()).toEqual(Object.keys(declarationCategories).map(category=>"declaration:"+category).sort());
    expect(new Set(witnesses.map(proof=>proof.id)).size).toBe(witnesses.length);
  });
  it.each(witnesses)("executes exact proof $id",async proof=>{
    await proof.run();
    if(verified.has(proof.id))throw Error("Duplicate executed evidence "+proof.id);
    verified.set(proof.id,new Set(proof.roles));
  });
  it("rejects a registered Host witness that executed no behavioral assertions",async()=>{
    let vacuousFailure:unknown;
    try{await withRegisteredHostProof(()=>{})();}catch(error){vacuousFailure=error;}
    expect(vacuousFailure).toMatchObject({message:"Registered Host witness executed no assertions"});
  });
  afterAll(()=>{
    // Deleting/skipping a proof still fails even if every remaining test
    // passes. The receipt check is deliberately independent of witness order.
    expect([...verified.keys()].sort()).toEqual(witnesses.map(proof=>proof.id).sort());
    // Semantic/runtime discriminants have compile-time exhaustive typed maps;
    // the independent authored inventory is compared at runtime.
    const inventory=[...requiredAuthoredRows(authoredInventory()),...requiredTypedRows,...requiredBaselineRows];
    expect(()=>verifyLedger(inventory,ledger,verified)).not.toThrow();
    // Final release gate: every applicable role has a current proof or an
    // independently tracked pre-existing unsupported position.
    expect(()=>verifyLedger(inventory,ledger,verified,true)).not.toThrow();
    const unfinished=ledger.map(row=>row.id==="condition.processingStage"?{...row,operations:{...row.operations,canvasCopy:pending(7,"Unfinished stage receipt")}}:row);
    expect(()=>verifyLedger(inventory,unfinished,verified,true)).toThrow("remaining migration condition.processingStage canvasCopy");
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
    expect(()=>verifyImmutableGeometryRevealHostRegistration('it.each(["#3041 root point"])("#2558 real Canvas mirror click reaches registered F12 in %s",withRegisteredHostProof(()=>{}))')).toThrow("Missing/changed required registered Source Host modes");
    expect(()=>verifyRevealCopySourceHostRegistration('it.each(["pick","cancel"])("#2682 registered Source reference copy uses the exact private authored site (%s)",()=>{})')).toThrow("Missing/changed required registered Source Host modes");
    expect(()=>verifyRevealCopyHostRegistration(registeredCanvasCases.filter(row=>row.name!=="#2701 path segment stale-source"))).toThrow("Missing/changed required registered Canvas Host case");
    expect(()=>verifyRevealCopyHostRegistration(registeredCanvasCases,'it.each(registeredCanvasCases)("real Canvas and registered Host copy: $name",withRegisteredHostProof(()=>{}))')).toThrow("Missing or duplicated");
    expect(()=>verifyRevealCopyHostRegistration(registeredCanvasCases,'it.skip.each(registeredCanvasCases)("real Canvas and registered Host copy: $name",()=>{})')).toThrow("Missing or duplicated");
    const withoutPlacementLink=ledger.map(row=>row.id==="condition.unplaced"?{...row,operations:{...row.operations,outputReveal:{...row.operations.outputReveal,partialEvidence:undefined}}}:row);
    expect(()=>verifyLedger(inventory,withoutPlacementLink,verified)).toThrow("proof link removed condition.unplaced/outputReveal");
    expect(()=>verifyLedger(inventory,ledger,new Map([...verified].filter(([id])=>id!=="canvas-projected-presentation")))).toThrow("missing/unrelated verification");
    const removeLink=ledger.map(row=>row.id==="condition.endpoint"?{...row,operations:{...row.operations,sourceCopy:{...row.operations.sourceCopy,partialEvidence:undefined}}}:row);
    expect(()=>verifyLedger(inventory,removeLink,verified)).toThrow("proof link removed condition.endpoint/sourceCopy");
    const downgrade=ledger.map(row=>row.id==="baseline.canvasOperand"?{...row,operations:{...row.operations,canvasReveal:pending(4,"Wrongly downgraded proof")}}:row);
    expect(()=>verifyLedger(inventory,downgrade,verified)).toThrow("proof link removed baseline.canvasOperand/canvasReveal");
    expect(Object.keys(canvasCopyInputKeys).sort()).toEqual(["canvasEligibleElementIds","compiled","evaluation","selectedElementId","singleCanvasCopy","stagedAuthoredMembers"]);
    expect(ledger.filter(row=>row.id.startsWith("geometryTarget.")||row.id.startsWith("propertyTarget.")||row.id.startsWith("referenceRole.")||row.id.startsWith("authoredTarget.")).every(row=>row.operations.canvasCopy.status==="not-applicable")).toBe(true);
    expect(ledger.find(row=>row.id==="authored.scalar.call.named-label")?.operations.canvasReveal.status).toBe("not-applicable");
    expect(ledger.find(row=>row.id==="authoredTarget.geometry-property")?.operations.sourceCopy.status).toBe("not-applicable");
  });
});
