// Shared registration data for the real Canvas/registered Host witness suite.
const snapshotSaveScenarios = ["hidden","missing","same-name","cancel","race","stale-source","stale-selection","stale-proof","stale-dependency","dependency-proof-race","graph","disposed","source-open-failed","provisional"] as const;
type RegisteredCanvasCase = {
  name: string;
  imported: boolean;
  generated: boolean;
  identityOnly: boolean;
  localModule: boolean;
  rootOnly: boolean;
  expected: string[];
  rustBeforeGraph?: boolean;
  overlapProbe?: boolean;
  dirtyProbe?: boolean;
  disposeProbe?: boolean;
  graphReplacementProbe?: boolean;
  aliasRoot?: boolean;
  emptyCopyProbe?: boolean;
  layerViewProbe?: true | "consumers" | "pick" | "previewReceipt" | "draftRetention" | "draftRetentionHidden" | "draftRetentionModule" | "draftRetentionDrift" | "recovery2955" | "recovery2955Immediate";
  multiCopyProbe?: boolean;
  publicMultiCopyProbe?: boolean;
  snapshotProbe?: boolean;
  snapshotSaveScenario?: typeof snapshotSaveScenarios[number];
  reuseInactiveDefinitionTab?: boolean;
  f12LayerReceiptProbe?: "unchanged" | "hide";
  lockedBezierProbe?: "normal" | "shift" | "cancel" | "blur" | "source stale" | "dependency stale" | "ordinary editable" | "late" | "rejection before release" | "rejection after release" | "relative onLine" | "relative between" | "relative local onLine" | "relative local between" | "relative local between distance" | "relative local reverse" | "relative local reverse after" | "relative local end" | "relative local cancel" | "relative local distance" | "relative local manual distance" | "relative local namespace" | "relative local module" | "relative local joined" | "relative local stale" | "relative local forged frame" | "relative local superseded receipt";
  auditPolar?: "root-angle"|"group-angle"|"root-distance"|"group-distance"|"local-root-angle"|"local-root-distance"|"local-const-angle"|"local-const-distance"|"local-group-angle"|"local-group-distance"|"center-distance"|"stale-angle"|"stale-dependency-angle" | "local-both-literals" | "local-tilted-angle" | "local-both-bound" | "local-snap-angle" | "local-coincident-heading" | "local-downward-angle" | "local-curve-distance" | "namespace-angle" | "namespace-distance" | "namespace-stale-angle" | "namespace-cancel-angle" | "local-namespace-angle" | "local-namespace-const-angle" | "local-namespace-const-distance" | "local-complex-angle" | "local-complex-const-angle" | "local-complex-distance" | "external-distance" | "external-dependent-distance" | "external-independent-distance" | "local-dependent-angle" | "local-negative-fixed-distance" | "local-zero-fixed-distance" | "local-negative-free-angle" | "local-crossing-angle" | "local-zero-free-angle" | "local-module-angle" | "local-module-distance" | "local-module-shared-angle" | "local-module-dependent-angle" | "local-module-stale-angle" | "local-zero-perpendicular-angle" | "local-negative-perpendicular-angle" | "local-immutable-zero-free-angle" | "local-negative-overlap-angle" | "local-negative-marker-overlap-angle" | "local-oblique-overlap-angle" | "local-module-immutable-angle";
  namespaceCanvasProbe?: true;
  generatedOrdinalProbe?: "local" | "saved";
  publicExampleCopy?: true;
  publicGeneratedPath?: "segment" | "bezier";
  generatedPathOutsideContract?: "derived source" | "deep instance";
  publicEndpointProbe?: "start" | "end";
  publicExampleLocal?: true;
  exampleCopyProbe?: "private" | "point" | "line" | "other-owner" | "local-point" | "local-line" | "stale" | "stale-source" | "stale-selection" | "stale-focus" | "cancel";
  draftCopyProbe?: true;
  draftF12Probe?: "fresh" | "complete" | "saved" | "source" | "old-eval" | "forged" | "fresh-two" | "fresh-early-escape" | "private" | "chooser-cancel" | "pick-active" | "pick-active-segment" | "pick-active-stale" | "pick-active-saved" | "pick-active-read-focus" | "pick-active-read-viewport" | "pick-active-focus-superseded" | "pick-active-focus" | "pick-active-forged" | "pick-active-old-frame" | "pick-active-before-host-start" | "pick-active-retired" | "never-started" | "cancel-button" | "restart" | "stale-selection" | "hidden" | "focus" | "interposed" | "different-hole" | "cycle";
  draftIdlePhase?: "never" | "cancel" | "restart-cancel";
};
export const registeredCanvasCases: RegisteredCanvasCase[] = [
  ...(["local", "saved"] as const).map(generatedOrdinalProbe => ({
    name: "#3271 ordinal " + generatedOrdinalProbe, generatedOrdinalProbe, imported: generatedOrdinalProbe === "saved",
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["segment", "bezier"] as const).flatMap(publicGeneratedPath => ([
    "line", "other-owner", ...(publicGeneratedPath === "segment"
      ? ["stale", "stale-source", "stale-selection", "stale-focus", "cancel", "private"] as const : [])
  ] as const).map(exampleCopyProbe => ({
    name: `#2701 path ${publicGeneratedPath} ${exampleCopyProbe}`,
    exampleCopyProbe, publicExampleCopy: true as const, publicGeneratedPath, imported: true, generated: false,
    identityOnly: false, localModule: false, rootOnly: false, expected: []
  }))),
  ...(["derived source", "deep instance"] as const).map(generatedPathOutsideContract => ({
    name: `#2701 path rejects ${generatedPathOutsideContract}`,
    exampleCopyProbe: "line" as const, publicExampleCopy: true as const, publicGeneratedPath: "segment" as const,
    generatedPathOutsideContract, imported: true, generated: false,
    identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["line", "other-owner", "stale", "stale-source", "stale-selection", "stale-focus", "cancel", "private"] as const).map((exampleCopyProbe, index) => ({
    name: `#2701 endpoint ${exampleCopyProbe}`, exampleCopyProbe, publicExampleCopy: true as const,
    publicEndpointProbe: index === 1 ? "end" as const : "start" as const, imported: true, generated: false,
    identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["normal","shift","cancel","blur","source stale","dependency stale","ordinary editable","late","rejection before release","rejection after release"] as const).map(lockedBezierProbe=>({name:"#2827 "+lockedBezierProbe+" locked Bézier pointer",lockedBezierProbe,imported:true,generated:false,identityOnly:false,localModule:false,rootOnly:false,expected:[]})),
  ...(["relative local onLine","relative local between","relative local between distance","relative local reverse","relative local reverse after","relative local end","relative local cancel","relative local distance","relative local manual distance","relative local joined","relative local namespace","relative local stale","relative local forged frame","relative local superseded receipt"] as const).map(lockedBezierProbe=>({name:"#2771 "+lockedBezierProbe,lockedBezierProbe,imported:false,generated:false,identityOnly:false,localModule:false,rootOnly:true,expected:[]})),
  {name:"#2771 relative local module",lockedBezierProbe:"relative local module",imported:false,generated:false,identityOnly:false,localModule:true,rootOnly:false,expected:[]},
  ...(["relative onLine","relative between"] as const).map(lockedBezierProbe=>({name:"#2771 "+lockedBezierProbe,lockedBezierProbe,imported:true,generated:false,identityOnly:false,localModule:false,rootOnly:false,expected:[]})),
  ...(["root-angle","group-angle","root-distance","group-distance","local-root-angle","local-root-distance","local-const-angle","local-const-distance","local-group-angle","local-group-distance","center-distance","stale-angle","stale-dependency-angle", "local-both-literals", "local-tilted-angle", "local-both-bound", "local-snap-angle", "local-coincident-heading", "local-downward-angle", "local-curve-distance"] as const).map(auditPolar=>({name:"#2726 "+auditPolar+" mixed polar pointer",auditPolar,imported:!auditPolar.startsWith("local-"),generated:false,identityOnly:false,localModule:false,rootOnly:false,expected:[]})),
  ...(["local-complex-angle","local-complex-const-angle","local-complex-distance","external-distance","external-dependent-distance","external-independent-distance","local-dependent-angle","local-negative-fixed-distance","local-zero-fixed-distance","local-negative-free-angle","local-crossing-angle","local-zero-free-angle","local-module-angle","local-module-distance","local-module-shared-angle","local-module-dependent-angle","local-module-stale-angle","local-zero-perpendicular-angle","local-negative-perpendicular-angle","local-immutable-zero-free-angle","local-negative-overlap-angle","local-negative-marker-overlap-angle","local-oblique-overlap-angle","local-module-immutable-angle"] as const).map(auditPolar=>({
    name:auditPolar.includes("overlap")||auditPolar.includes("immutable")?"#3228 "+auditPolar:"#3228 consumed fixed numeric input "+auditPolar,auditPolar,imported:!auditPolar.startsWith("local-"),
    generated:false,identityOnly:false,localModule:false,rootOnly:false,expected:[]
  })),
  { name:"#2970 namespace overlap owners",namespaceCanvasProbe:true,imported:true,
    generated:false,identityOnly:false,localModule:false,rootOnly:false,expected:[] },
  ...(["namespace-angle","namespace-distance","namespace-stale-angle","namespace-cancel-angle","local-namespace-angle","local-namespace-const-angle","local-namespace-const-distance"] as const).map(auditPolar=>({
    name:"#2970 "+auditPolar+" mixed polar pointer",auditPolar,imported:!auditPolar.startsWith("local-"),
    generated:false,identityOnly:false,localModule:false,rootOnly:false,expected:[]
  })),
  ...(["point", "line", "other-owner", "local-point", "local-line", "stale", "stale-source", "stale-selection", "stale-focus", "cancel"] as const).map(exampleCopyProbe => ({
    name: `#2701 actual Example tail ${exampleCopyProbe}`, exampleCopyProbe, imported: !exampleCopyProbe.startsWith("local-"),
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["line", "other-owner", "private", "stale", "stale-source", "stale-selection", "stale-focus", "cancel"] as const).map(exampleCopyProbe => ({
    name: `#2701 actual Example public segment ${exampleCopyProbe}`, exampleCopyProbe, publicExampleCopy: true as const,
    imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["line", "other-owner", "private", "stale-source", "stale-selection", "stale-focus", "cancel"] as const).map(exampleCopyProbe => ({
    name: `#2701 actual local Example public segment ${exampleCopyProbe}`, exampleCopyProbe,
    publicExampleCopy: true as const, publicExampleLocal: true as const,
    imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["fresh", "fresh-two", "saved", "source", "old-eval", "forged", "pick-active", "never-started",
    "cancel-button", "restart", "stale-selection", "hidden", "private", "chooser-cancel", "focus", "different-hole", "cycle"] as const).map(draftF12Probe => ({
    name: `#2701 draft Copy ${draftF12Probe}`, draftF12Probe, draftCopyProbe: true as const, imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["fresh", "complete", "saved", "source", "old-eval", "forged", "fresh-two", "fresh-early-escape", "pick-active", "pick-active-segment", "pick-active-stale", "pick-active-saved", "pick-active-read-focus", "pick-active-read-viewport", "pick-active-focus-superseded", "pick-active-focus", "pick-active-forged", "pick-active-old-frame", "pick-active-before-host-start", "pick-active-retired", "never-started", "cancel-button", "restart", "stale-selection", "hidden", "focus", "different-hole", "cycle"] as const).map(draftF12Probe => ({
    name: `#2699 actual draft Rail ${draftF12Probe}`, draftF12Probe, imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["never", "cancel", "restart-cancel"] as const).map(draftIdlePhase => ({
    name: `#2699 second Rail ${draftIdlePhase}`,
    draftF12Probe: "fresh-two" as const, draftIdlePhase, imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  ...(["saved", "source", "old-eval", "forged", "stale-selection", "hidden", "private", "focus", "interposed", "different-hole", "cycle"] as const).map(draftF12Probe => ({
    name: `#2699 idle rejects ${draftF12Probe}`,
    draftF12Probe, draftIdlePhase: "never" as const, imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: []
  })),
  { name: "#1761 imported", publicMultiCopyProbe: true, imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Root::Out", "G1::I::Out", "G2::I::Out"] },
  { name: "#2035 imported ordinary Edge dirty dependency", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, expected: ["Root::Edge", "G1::I::Edge", "G2::I::Edge"] },
  { name: "#2035 stale-graph ordinary F12", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, graphReplacementProbe: true, expected: ["Root::Edge", "G1::I::Edge", "G2::I::Edge"] },
  { name: "#2035 imported ordinary notice retired on panel disposal", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, disposeProbe: true, expected: ["Root::Edge", "G1::I::Edge", "G2::I::Edge"] },
  { name: "#2035 imported generated dirty dependency", imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, dirtyProbe: true, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#2053 ordinary local Module", imported: false, generated: false, identityOnly: false, localModule: true, rootOnly: false, expected: ["Root::Out"] },
  { name: "#2053 ordinary overlap", imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, overlapProbe: true, expected: ["Straight"] },
  { name: "#2053 generated overlap", imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: false, overlapProbe: true, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#2766 layer receipts resume after native drag preview", layerViewProbe: "previewReceipt",
    imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2857 draft layer retention", layerViewProbe: "draftRetention", imported: true, generated: false,
    identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2857 draft layer retention hidden control", layerViewProbe: "draftRetentionHidden", imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2857 draft layer retention Module between", layerViewProbe: "draftRetentionModule", imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2857 draft layer retention retires a changed Source default", layerViewProbe: "draftRetentionDrift", imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2955 layer recovery after invalid group (immediate graph)", layerViewProbe: "recovery2955Immediate", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2955 layer recovery after invalid group (delayed graph)", layerViewProbe: "recovery2955", imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2766 saved graph Layer display", layerViewProbe: true, imported: true, generated: false,
    identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2766 saved copy and overlap observe temporary Layers", layerViewProbe: "consumers", imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2766 saved Pick observes exact temporary Layers", layerViewProbe: "pick", imported: true,
    generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: [] },
  { name: "#2086 no-selection shortcut", imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, emptyCopyProbe: true, expected: ["Straight"] },
  { name: "#1761 standalone", imported: false, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Straight"] },
  { name: "#2161 multiple Canvas selections and held native Snapshot", snapshotProbe: true, multiCopyProbe: true, imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#3221 exact aliased Canvas Snapshot", aliasRoot: true, snapshotProbe: true, multiCopyProbe: true, imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  ...snapshotSaveScenarios.map(snapshotSaveScenario => ({
    name: `#3221 standalone save (${snapshotSaveScenario})`,
    snapshotSaveScenario,
    snapshotProbe: true, multiCopyProbe: true, imported: snapshotSaveScenario==="stale-dependency"||snapshotSaveScenario==="dependency-proof-race"||snapshotSaveScenario==="graph", generated: true,
    identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"],
  })),
  { name: "#2161 multiple imported Canvas selections", multiCopyProbe: true, imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#2161 identity-only multi selection (graph before Rust)", multiCopyProbe: true, imported: false, generated: true, identityOnly: true, rustBeforeGraph: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#2161 identity-only multi selection (Rust before graph)", multiCopyProbe: true, imported: false, generated: true, identityOnly: true, rustBeforeGraph: true, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1797 generated local", imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1797 generated identity-only (graph before Rust)", imported: false, generated: true, identityOnly: true, rustBeforeGraph: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1797 generated identity-only (Rust before graph)", imported: false, generated: true, identityOnly: true, rustBeforeGraph: true, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1797 generated local Module", imported: false, generated: true, identityOnly: false, localModule: true, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1797 generated root-only graph", imported: false, generated: true, identityOnly: false, localModule: false, rootOnly: true, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#2091 ordinary graph caller in edited root", reuseInactiveDefinitionTab: true, imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Root::Out", "G1::I::Out", "G2::I::Out"] },
  { name: "#2091 generated re-export F12", reuseInactiveDefinitionTab: true, imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  ...(["unchanged", "hide"] as const).map(f12LayerReceiptProbe => ({
    name: `#2766 generated re-export F12 with Layer receipt (${f12LayerReceiptProbe})`, f12LayerReceiptProbe,
    reuseInactiveDefinitionTab: true, imported: true, generated: true, identityOnly: false, localModule: false,
    rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"]
  })),
  { name: "#1797 generated with saved dependency", imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1843 generated exact alias F12", aliasRoot: true, imported: true, generated: true, identityOnly: false, localModule: false, rootOnly: false, expected: ["Mark[0]", "Mark[1]", "Mark[2]"] },
  { name: "#1843 ordinary exact alias F12", aliasRoot: true, imported: true, generated: false, identityOnly: false, localModule: false, rootOnly: false, expected: ["Root::Out", "G1::I::Out", "G2::I::Out"] }
];
