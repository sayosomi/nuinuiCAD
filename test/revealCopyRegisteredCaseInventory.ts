import { readFileSync } from "node:fs";
import ts from "typescript";
import { registeredCanvasCases } from "./registeredCanvasCases";

// Independent required registrations, not obtained from the implementation's
// successful candidate list. The real Host suite consumes the same actual
// case registry; the ledger verifies missing/duplicate or changed cases.
export const requiredRevealCopyHostCases=[
  ["#2701 path segment line",{publicExampleCopy:true,publicGeneratedPath:"segment",exampleCopyProbe:"line"},["condition.generatedPart/canvasCopy"]],
  ["#2701 path segment other-owner",{publicExampleCopy:true,publicGeneratedPath:"segment",exampleCopyProbe:"other-owner"},["condition.multipleInstances/canvasCopy"]],
  ["#2701 path segment private",{publicExampleCopy:true,exampleCopyProbe:"private"},["condition.privateMember/canvasCopy"]],
  ["#2701 path segment stale",{publicExampleCopy:true,exampleCopyProbe:"stale"},["condition.staleDependency/canvasCopy"]],
  ["#2701 path segment stale-source",{publicExampleCopy:true,exampleCopyProbe:"stale-source"},["condition.staleSource/canvasCopy","canvasCopyIdentityField.documentVersion/canvasCopy","canvasCopyIdentityField.normalizedSource/canvasCopy"]],
  ["#2701 path segment stale-selection",{publicExampleCopy:true,exampleCopyProbe:"stale-selection"},["condition.selectionChanged/canvasCopy","canvasCopyIdentityField.generation/canvasCopy","canvasCopyIdentityField.runtimeElementId/canvasCopy"]],
  ["#2701 path segment stale-focus",{publicExampleCopy:true,exampleCopyProbe:"stale-focus"},["condition.selectionChanged/canvasCopy"]],
  ["#2701 path segment cancel",{publicExampleCopy:true,exampleCopyProbe:"cancel"},["condition.cancellation/canvasCopy"]],
  ["#2701 endpoint line",{publicEndpointProbe:"start",publicExampleCopy:true},["condition.endpoint/canvasCopy"]],
  ["#2701 endpoint other-owner",{publicEndpointProbe:"end",publicExampleCopy:true},["condition.endpoint/canvasCopy","condition.multipleInstances/canvasCopy"]],
  ["#2701 actual Example tail point",{exampleCopyProbe:"point",imported:true},["condition.rootVsExample/canvasCopy","canvasCopyIdentityField.localExample/canvasCopy"]],
  ["#2701 draft Copy hidden",{draftCopyProbe:true,draftF12Probe:"hidden"},["condition.partialVisibility/canvasCopy"]],
  ["#1761 imported",{publicMultiCopyProbe:true,imported:true},["condition.savedGraph/canvasCopy","canvasCopyIdentityField.graph/canvasCopy"]],
  ["#2161 multiple imported Canvas selections",{multiCopyProbe:true,imported:true,generated:true},["canvasCopyIdentityField.batchSelectionGeneration/canvasCopy"]],
  ["#1797 generated local",{generated:true,imported:false,rootOnly:false,localModule:false},["canvasCopyGeneratedField.ordinal/canvasCopy","canvasCopyGeneratedField.occurrencePath/canvasCopy"]],
  ["#1797 generated identity-only (graph before Rust)",{generated:true,identityOnly:true},["canvasCopyIdentityField.localGraph/canvasCopy"]],
  ["#1797 generated with saved dependency",{generated:true,imported:true},["canvasCopyGeneratedField.templateElementId/canvasCopy","canvasCopyGeneratedField.sourceStatementId/canvasCopy","canvasCopyGeneratedField.sourceDocumentId/canvasCopy","canvasCopyGeneratedField.evaluationRequestRevision/canvasCopy","canvasCopyGeneratedField.sourceRevision/canvasCopy"]]
] as const;

// A callback name is not execution evidence. Verify the actual registration
// uses the runtime assertion receipt guard around a nonempty witness. The
// guard itself rejects a vacuous body when the CI suite executes it.
const guardedWitness=(callback:ts.Expression|undefined):boolean=>{
 if(!callback||!ts.isCallExpression(callback)||!ts.isIdentifier(callback.expression)||
    callback.expression.text!=="withRegisteredHostProof"||callback.arguments.length!==1)return false;
 const body=callback.arguments[0]!;
 if(!ts.isArrowFunction(body)&&!ts.isFunctionExpression(body))return false;
 let assertion=false;
 const visit=(node:ts.Node)=>{
  if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==="expect")assertion=true;
  ts.forEachChild(node,visit);
 };
 visit(body.body);
 return assertion;
};

export const verifyRevealCopyHostRegistration=(cases:readonly object[]=registeredCanvasCases,registrationSource=readFileSync("vscode-extension/src/extension.test.ts","utf8"))=>{
 const file=ts.createSourceFile("extension.test.ts",registrationSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 let registrations=0;
 const visit=(node:ts.Node)=>{
   if(ts.isCallExpression(node)&&ts.isCallExpression(node.expression)){
     const each=node.expression,callee=each.expression;
     if(ts.isPropertyAccessExpression(callee)&&ts.isIdentifier(callee.expression)&&callee.expression.text==="it"&&callee.name.text==="each"&&
        each.arguments.length===1&&ts.isIdentifier(each.arguments[0]!)&&each.arguments[0]!.text==="registeredCanvasCases"&&
        node.arguments.length>=2&&ts.isStringLiteral(node.arguments[0]!)&&node.arguments[0]!.text==="real Canvas and registered Host copy: $name"&&guardedWitness(node.arguments[1]))registrations++;
   }
   ts.forEachChild(node,visit);
 };
 visit(file);
 if(registrations!==1)throw Error("Missing or duplicated actual registered Canvas Host suite");
 for(const [name,fields] of requiredRevealCopyHostCases){
   const rows=cases.filter(row=>"name" in row&&row.name===name);
   if(rows.length!==1||Object.entries(fields).some(([key,value])=>(rows[0] as Record<string,unknown>)[key]!==value))throw Error("Missing/changed required registered Canvas Host case "+name);
 }
};

// Existing native registered Source command controls (not merely query tests).
// Keep the exact mode matrix attached to the tests that actually invoke the
// registered command and observe clipboard/no-clipboard results.
export const requiredRevealCopySourceHostCases=[
 ["#2682 registered Source reference copy uses the exact private authored site (%s)",["pick","cancel","stale"],["condition.privateMember/sourceCopy","condition.cancellation/sourceCopy","condition.selectionChanged/sourceCopy","condition.multipleInstances/sourceCopy","condition.rootVsExample/sourceCopy"]],
 ["#2682 registered saved generated endpoint and whole choice (stale=%s)",[false,true],["condition.savedGraph/sourceCopy","condition.staleDependency/sourceCopy","condition.generatedPart/sourceCopy","condition.endpoint/sourceCopy"]],
 ["#3071 registered typed receiver with saved suppliers (%s)",["index-pick","field-pick","endpoint-pick","whole-pick","index-cancel","field-cancel","index-version","field-selection","index-dependency","field-dependency"],["geometryTarget.collectionIndex/sourceCopy","geometryTarget.recordFieldValue/sourceCopy","condition.savedGraph/sourceCopy","condition.staleDependency/sourceCopy","condition.selectionChanged/sourceCopy","condition.cancellation/sourceCopy","condition.endpoint/sourceCopy"]],
 ["#3072 registered generated part declaration name (%s)",["lower-pick","upper-pick","copy-pick","dot-pick","again-pick","head-excluded","lower-cancel","dot-selection","copy-version","upper-dependency","dot-dependency"],["authored.statement.extract.member-name/sourceCopy","authored.statement.element.generated-member/sourceCopy","authored.intervalPartField.name/sourceCopy","authored.sourcePartField.name/sourceCopy","condition.generatedPart/sourceCopy","condition.savedGraph/sourceCopy","condition.staleDependency/sourceCopy","condition.selectionChanged/sourceCopy","condition.cancellation/sourceCopy"]],
 ["#3074 registered nested literal ordinal resolves to the same actual Rust row",null,["geometryTarget.forGroupOccurrence/sourceCopy","authored.statement.transformation.target/sourceCopy","condition.generatedPart/sourceCopy","condition.processingStage/sourceCopy"]],
 ["#3074 registered indexed mutation under independent caller control (%s)",["if-geometry","if-ordinal","dynamic-loop","collection","carry","collection-carry","unknown-provider","inactive"],["geometryTarget.forGroupOccurrence/sourceCopy","authored.statement.transformation.target/sourceCopy"]],
 ["#3074 registered completed provider and caller-only dynamic control (%s)",["if","for","collection","carry","collection-carry","unknown-provider","inactive","shared-future"],["geometryTarget.forGroupOccurrence/sourceCopy"]],
 ["#3074 registered completed-prefix and control target (%s)",["separate","same-zero","same-future","nested-prefix","nested-future","conditional-target","loop-target"],["geometryTarget.forGroupOccurrence/sourceCopy","authored.statement.transformation.target/sourceCopy"]],
 ["#3074 registered transformation and static generated reference (%s)",["target-first-pick","target-second-pick","target-endpoint-pick","target-whole-pick","public-pick","generated-zero-pick","generated-one-pick","generated-whole-pick","generated-target-pick","generated-target-end-pick","part-pick","target-cancel","generated-version","target-selection","generated-dependency","public-dependency","outside-excluded","aggregate-excluded"],["authored.statement.transformation.target/sourceCopy","geometryTarget.forGroupOccurrence/sourceCopy","condition.savedGraph/sourceCopy","condition.staleDependency/sourceCopy","condition.selectionChanged/sourceCopy","condition.cancellation/sourceCopy","condition.endpoint/sourceCopy"]],
 ["#3073 registered export and nominal view reference (%s)",["rhs-pick","shorthand-pick","view-pick","view-endpoint-pick","view-whole-pick","public-pick","alias-excluded","rhs-cancel","shorthand-version","view-selection","rhs-dependency","view-dependency"],["authored.statement.moduleExportBlock.target-path/sourceCopy","authored.statement.moduleExportBlock.shorthand/sourceCopy","geometryTarget.instanceViewMember/sourceCopy","geometryTarget.deferredModuleExport/sourceCopy","condition.savedGraph/sourceCopy","condition.staleDependency/sourceCopy","condition.selectionChanged/sourceCopy","condition.cancellation/sourceCopy"]]
] as const;

const verifyLiteralHostRegistration=(registrationSource:string,required:readonly (readonly [string,readonly (string|boolean)[]|null,readonly string[]])[])=>{
 const file=ts.createSourceFile("registered-host.test.ts",registrationSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 for(const [name,expected] of required){
  const observed:unknown[][]=[];
  const visit=(node:ts.Node)=>{
   if(ts.isCallExpression(node)&&node.arguments.length>=2&&ts.isStringLiteral(node.arguments[0]!)&&node.arguments[0]!.text===name&&guardedWitness(node.arguments[1])){
    if(expected===null&&ts.isIdentifier(node.expression)&&node.expression.text==="it")observed.push([]);
    else if(ts.isCallExpression(node.expression)){
     const each=node.expression,callee=each.expression;
     if(ts.isPropertyAccessExpression(callee)&&ts.isIdentifier(callee.expression)&&callee.expression.text==="it"&&callee.name.text==="each"&&each.arguments.length===1){
      const argument=each.arguments[0]!,array=ts.isAsExpression(argument)?argument.expression:argument;
      if(ts.isArrayLiteralExpression(array))observed.push(array.elements.map(element=>ts.isStringLiteral(element)?element.text:element.kind===ts.SyntaxKind.TrueKeyword?true:element.kind===ts.SyntaxKind.FalseKeyword?false:null));
     }
    }
   }
   ts.forEachChild(node,visit);
  };
  visit(file);
  if(observed.length!==1||JSON.stringify(observed[0])!==JSON.stringify(expected??[]))throw Error("Missing/changed required registered Source Host modes "+name);
 }
};
export const verifyRevealCopySourceHostRegistration=(registrationSource=readFileSync("vscode-extension/src/extensionMutation.test.ts","utf8"))=>
 verifyLiteralHostRegistration(registrationSource,requiredRevealCopySourceHostCases);

export const requiredImmutableGeometryRevealHostCases=[
  ["#2558 real Canvas mirror click reaches registered F12 in %s",[
    "root","same-file Module Example","#2596 root reveal","#2598 external occurrences","#2597 Fit",
    "#2611 nested Module reveal","#2611 ambiguous Module reveal",
    "#2615 root const","#2615 Module Example const","#2615 saved external const",
    "#3041 root point","#3041 Module Example path","#3041 saved external path","#3041 saved external alias path",
    "#3076 conditional Module","#3076 generated Module","#3076 ambiguous generated Module"
  ],["immutableComputed.point/canvasReveal","immutableComputed.line/canvasReveal","immutableComputed.arcLine/canvasReveal",
    "condition.immutableValue/canvasReveal","condition.cancellation/canvasReveal","condition.staleDependency/canvasReveal"]]
] as const;
export const verifyImmutableGeometryRevealHostRegistration=(registrationSource=readFileSync("vscode-extension/src/extensionMutation.test.ts","utf8"))=>
  verifyLiteralHostRegistration(registrationSource,requiredImmutableGeometryRevealHostCases);

export const requiredRevealLifecycleHostCases=[
 ["vscode-extension/src/extensionMutation.test.ts",[
  ["#3323 registered local generated part Reveal (%s)",["current","cold","module-multiple"],
   ["authored.statement.extract.member-name/canvasReveal","authored.sourcePartField.name/canvasReveal","authored.intervalPartField.name/canvasReveal","condition.generatedPart/canvasReveal","condition.selectionChanged/canvasReveal"]],
  ["#3084 registered exact generated part Reveal (%s)",["current","module-multiple","example-only","cold","stale-saved","stale-output","selection-changed","conditional-active","conditional-inactive","conditional-else","loop-one","loop-many","module-conditional","module-loop"],
   [...["authored.statement.extract.member-name","authored.statement.element.generated-member","authored.intervalPartField.name","authored.sourcePartField.name","condition.generatedPart","condition.savedGraph","condition.staleDependency","condition.selectionChanged","condition.processingStage"].flatMap(role=>[role+"/canvasReveal",role+"/outputReveal"])]]
 ]],
 ["vscode-extension/src/namespaceCanvasHost.test.ts",[
  ["#2947 registered four operations share the same saved and generated fixture",null,[
   "condition.rootVsExample/canvasReveal","condition.rootVsExample/sourceCopy","condition.rootVsExample/canvasCopy",
   "condition.savedGraph/canvasReveal","condition.savedGraph/outputReveal","condition.savedGraph/sourceCopy","condition.savedGraph/canvasCopy",
   "condition.multipleInstances/canvasReveal","condition.multipleInstances/outputReveal","condition.multipleInstances/sourceCopy","condition.multipleInstances/canvasCopy",
   "condition.processingStage/canvasReveal","condition.processingStage/outputReveal","condition.processingStage/sourceCopy","condition.processingStage/canvasCopy",
   "condition.endpoint/canvasReveal","condition.endpoint/outputReveal","condition.endpoint/sourceCopy","condition.endpoint/canvasCopy",
   "condition.multiplePlacements/outputReveal"
  ]]
 ]],
 ["vscode-extension/src/extensionSourceCommands.test.ts",[
  ["#1809 ignores stale navigation while Canvas rehydrates: %s",["superseded","caret moved","Source edited"],["condition.selectionChanged/canvasReveal","condition.cancellation/canvasReveal"]]
 ]],
 ["vscode-extension/src/outputPreviewRevealFeature.test.ts",[
  ["replaces pending L with M and rechecks visibility during graph dispatch and result proofs",null,["condition.selectionChanged/outputReveal"]],
  ["replaces older warm requests and ignores their late results",null,["condition.selectionChanged/outputReveal"]],
  ["invalidates pending and in-flight requests when the session is disposed",null,["condition.cancellation/outputReveal"]]
 ]],
 ["vscode-extension/src/extension.test.ts",[
  ["#1743 proves stale text through native copy and rejects %s",["saved change before final confirmation","Source edit during late request","saved change during late request","failed late request","replacement incarnation","error payload"],["canvasCopyIdentityField.staleGraph/canvasCopy","canvasCopyIdentityField.incarnationId/canvasCopy","canvasCopyIdentityField.hostDocumentUri/canvasCopy","canvasCopyIdentityField.graph/canvasCopy","canvasCopyIdentityField.localGraph/canvasCopy"]]
 ]]
] as const;
export const verifyRevealLifecycleHostRegistration=()=>{
 for(const [path,cases] of requiredRevealLifecycleHostCases)verifyLiteralHostRegistration(readFileSync(path,"utf8"),cases);
 verifyImmutableGeometryRevealHostRegistration();
};
