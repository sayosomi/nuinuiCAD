import { expect, it } from "vitest";
import { compileDslDocument, moduleParameterScalarBindingIdFor, parseDslSnapshot, queryDslCanvasRevealSourceTarget } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import {prepareGeneratedOccurrenceInputInspection} from "../geometry/generatedOccurrenceInputInspection";
import { proveGeneratedOccurrenceInputSite,selectedGeometryValueGeneratedIndexAtPath } from "../../packages/nui-language/src/dsl/dslGeneratedOccurrenceInputProof";

it.each(["root", "module"] as const)("preserves the exact authored index position of repeated generated operands in %s wire slots", scope => {
  const index = scope === "root" ? "1" : "I";
  const body = [
    "for n in range(min:10,max:30,step:10) {",
    "  point P=coordinate(x:n,y:20)",
    "}",
    `line Equal=segment(start:P[${index}],end:P[${index}])`,
    `curve Knots=bezier(start:(0,0),end:(40,40),startAngle:0,startLength:5,endAngle:180,endLength:5,intermediates:[knot(point:P[${index}],angle:0,incoming:1,outgoing:1),knot(point:P[${index}],angle:0,incoming:2,outgoing:2)])`
  ];
  const source = ["nui 1", ...(scope === "module" ? ["module M(I:number) {", ...body, "}",
    "instance A=M(I:0)", "instance B=M(I:2)"] : body)].join("\n");
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 41 });
  const compiled = compileDslDocument(source, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `occurrence-site:${i}`]))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("Expected current compiled document");
  const prepared = prepareRustEvaluation(compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }));
  expect(prepared.rustEligible).toBe(true);
  const rows = prepared.input.geometryInputTargets ?? [];
  for (const name of ["Equal", "Knots"]) {
    const statementIndex = compiled.statements.findIndex(s => s.kind === "element" && s.name === name);
    const statement = compiled.statements[statementIndex]!;
    const line = source.slice(statement.documentRange.from, statement.documentRange.to).trim();
    const starts = [...line.matchAll(/P\[/g)].map(m => m.index! + 2);
    expect(starts).toHaveLength(2);
    for (const [ordinal, start] of starts.entries()) {
      const position=statement.documentRange.from+line.indexOf(`P[${index}]`, start-2);
      const snapshot={normalizedSource:source,sourceRevision:41};
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position});
      expect(query.status).toBe("resolved");
      if(query.status!=="resolved")throw Error("Missing source target");
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      expect(proof?.addresses).toHaveLength(scope==="root"?1:2);
      expect(proof?.site.expectedText).toBe(`P[${index}]`);
      expect(proof?.addresses.every(address=>address.expectedTarget.index?.span.start===starts[ordinal])).toBe(true);
      expect(proveGeneratedOccurrenceInputSite({...snapshot,sourceRevision:42},compiled,query.target)).toBeNull();
      if(!proof||!compiled.moduleGeometryRuntime)throw Error("Expected the authoritative slot map");
      const address=proof.addresses[0]!;
      const original=compiled.moduleGeometryRuntime;
      const removed=new Map(original.geometryInputAuthoredOccurrenceSitesByRuntimeElementId);
      removed.delete(address.consumerTemplateId);
      expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...original,
        geometryInputAuthoredOccurrenceSitesByRuntimeElementId:removed}},query.target)).toBeNull();
      const changed=new Map(original.geometryInputTargetsByRuntimeElementId);
      const slots=new Map(changed.get(address.consumerTemplateId));
      slots.set(address.parameterKey,{...address.expectedTarget,templateElementId:"foreign-template"});
      changed.set(address.consumerTemplateId,slots);
      expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...original,
        geometryInputTargetsByRuntimeElementId:changed}},query.target)).toBeNull();
      if(scope==="root"&&name==="Knots"){
        const aliases=new Map(compiled.geometryInputTargetsByElementId);
        const rootSlots=new Map(aliases.get(address.consumerTemplateId));
        rootSlots.delete(`intermediates:${ordinal}:point`);
        aliases.set(address.consumerTemplateId,rootSlots);
        expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,geometryInputTargetsByElementId:aliases},query.target)).toBeNull();
        expect(address.aliasParameterKeys).toEqual([`intermediates:${ordinal}:point`]);
        expect(prepareGeneratedOccurrenceInputInspection(proof,prepared.input)).not.toBeNull();
        const aliasKey=address.aliasParameterKeys![0]!;
        for(const mutation of ["remove","change","duplicate"] as const){
          const forged={...prepared.input,geometryInputTargets:prepared.input.geometryInputTargets?.map(row=>{
            if(row.elementId!==address.consumerTemplateId)return row;
            const item=row.parameters.find(p=>p.parameterKey===aliasKey)!;
            const parameters=mutation==="remove"?row.parameters.filter(p=>p!==item):mutation==="duplicate"?[...row.parameters,item]:
              row.parameters.map(p=>p===item?{...item,target:{...address.expectedTarget,index:{kind:"numberLiteral" as const,value:99,span:{start:0,end:2},type:{kind:"number" as const}}}}:p);
            return {...row,parameters};
          })};
          expect(prepareGeneratedOccurrenceInputInspection(proof,forged)).toBeNull();
        }
      }
    }
    const entries = compiled.moduleMaterialization!.executionStatements.filter(e => e.sourceStatementIndex === statementIndex);
    expect(entries).toHaveLength(scope === "root" ? 1 : 2);
    for (const entry of entries) {
      const row = rows.find(r => r.elementId === entry.runtimeElementId)!;
      const element = compiled.document.elements.find(e => e.id === entry.runtimeElementId)!;
      const keys = name === "Equal" ? [["startPoint"], ["endPoint"]] : element.type === "bezierCurve"
        ? element.intermediatePoints.map((k, ordinal) => [`intermediates:${ordinal}:point`, `intermediate:${k.id}:point`]) : [];
      expect(keys).toHaveLength(2);
      for (const [ordinal, aliases] of keys.entries()) {
        const expectedSpan = { start: starts[ordinal], end: starts[ordinal]! + index.length };
        const parameters = row.parameters.filter(p => aliases.includes(p.parameterKey));
        expect(parameters.length).toBe(scope === "root" && name === "Knots" ? 2 : 1);
        for (const parameter of parameters) expect(parameter.target).toMatchObject({
          kind: "forGroupOccurrence", index: { span: expectedSpan }
        });
        if (parameters.length === 2) expect(parameters[0]!.target).toEqual(parameters[1]!.target);
        const key = aliases.at(-1)!;
        const proof = compiled.moduleGeometryRuntime?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId
          ?.get(entry.runtimeElementId)?.get(key);
        expect(proof).toMatchObject({ statementIndex, parameterKey: aliases[0], span: {
          start: expectedSpan.start! - 2, end: expectedSpan.end + 1
        }, source: `P[${index}]`, role: "pointReference" });
      }
    }
  }
});

it.each(["root-graph", "saved-graph"] as const)("binds direct occurrence proof to the exact %s document and instance roster",async mode=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}
    =await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const id=documentIdFromHost("file:///proof/main.nui");
  const source=["nui 1",...(mode==="saved-graph"?['import "./lib.nui" as lib',"module M(I:number) {"]:[]),
    "for n in range(min:10,max:30,step:10) {", "point P=coordinate(x:n,y:20)", "}",
    `line Consumer=segment(start:P[${mode==="saved-graph"?"I":"1"}],end:(0,0))`,
    ...(mode==="saved-graph"?["}","instance A=M(I:0)","instance B=M(I:2)","instance Foreign=lib::M(I:1)"]:[])].join("\n");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:51,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///proof/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),
      normalizedSource:"nui 1\nexport module M(I:number) {\nfor n in range(min:10,max:30,step:10) {\npoint P=coordinate(x:n+100,y:20)\n}\nline Consumer=segment(start:P[I],end:(0,0))\n}"}})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:51,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const snapshot={normalizedSource:source,sourceRevision:51};
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("start:P[")+6});
  if(query.status!=="resolved")throw Error("Missing exact source site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.site.sourceDocumentId).toBe(id);
  expect(proof?.addresses).toHaveLength(mode==="saved-graph"?2:1);
  expect(new Set(proof?.addresses.map(a=>a.targetTemplateId)).size).toBe(mode==="saved-graph"?2:1);
  for(const address of proof?.addresses??[]){
    const consumer=compiled.moduleMaterialization?.executionStatements.find(entry=>entry.runtimeElementId===address.consumerTemplateId);
    const target=compiled.moduleMaterialization?.executionStatements.find(entry=>entry.runtimeElementId===address.targetTemplateId);
    expect(consumer?.instancePath).toEqual(target?.instancePath);
    expect(consumer?.origin?.sourceDocumentId??id).toBe(id);
    expect(target?.origin?.sourceDocumentId??id).toBe(id);
  }
});

it.each(["root","module"] as const)("records repeated aggregate operands by actual member rather than the repeated spelling: %s",mode=>{
  const body=["for i in range(min:0,max:2,step:1) {",
    "line L=segment(start:(0,i*10),end:(10,i*10))","}",
    "line O=offset(sources:[L[1],L[1],L[1]],distance:2,side:@left,closed:false)"];
  const source=["nui 1",...(mode==="module"?["module M(){",...body,"}","instance A=M()","instance B=M()"]:body)].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"array-slot:"+i]))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing array owner");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  for(const [ordinal,match] of [...source.matchAll(/L\[1\]/g)].entries()){
    const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:match.index!+1});
    if(query.status!=="resolved")throw Error("Missing array source member");
    const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
    expect(proof?.addresses).toHaveLength(mode==="root"?1:2);
    if(!proof)throw Error("Missing member proof");
    expect(proof.addresses.every(address=>address.targetMemberIndex===ordinal&&address.expectedParameterTargets?.length===3)).toBe(true);
    expect(prepareGeneratedOccurrenceInputInspection(proof,prepared.input)).not.toBeNull();
  }
});

it("proves qualified generated export consumers by exact caller and public identity",()=>{
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10))","}","export { Dynamic:L[I], Fixed:L[2] }","}",
    "instance A=M(I:1)","instance B=M(I:2)","line UseA=from(source:A.Dynamic)","line UseB=from(source:B.Dynamic)","line UseFixed=from(source:A.Fixed)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"public-slot:"+i])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing qualified document");
  const a=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("A.Dynamic")+2});
  const b=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("B.Dynamic")+2});
  if(a.status!=="resolved"||b.status!=="resolved")throw Error("Missing public site");
  const proofA=proveGeneratedOccurrenceInputSite(snapshot,compiled,a.target);
  const proofB=proveGeneratedOccurrenceInputSite(snapshot,compiled,b.target);
  expect(proofA?.addresses).toHaveLength(1);expect(proofB?.addresses).toHaveLength(1);
  const addressA=proofA!.addresses[0]!,addressB=proofB!.addresses[0]!;
  expect(addressA.targetTemplateId).not.toBe(addressB.targetTemplateId);
  const fixed=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("A.Fixed")+2});
  if(fixed.status!=="resolved")throw Error("Missing fixed public site");
  const fixedProof=proveGeneratedOccurrenceInputSite(snapshot,compiled,fixed.target);
  const fixedAddress=fixedProof!.addresses[0]!;
  expect(fixedAddress.targetTemplateId).toEqual(addressA.targetTemplateId);
  const sameTemplateTamper=new Map(compiled.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId);
  sameTemplateTamper.set(addressA.consumerTemplateId,new Map([[addressA.parameterKey,fixedAddress.expectedTarget]]));
  expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...compiled.moduleGeometryRuntime!,
    geometryInputTargetsByRuntimeElementId:sameTemplateTamper}},a.target)).toBeNull();
  const runtime=compiled.moduleGeometryRuntime!;
  const sources=new Map(runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId);
  const sites=new Map(sources.get(addressA.consumerTemplateId));
  const site=sites.get(addressA.parameterKey)!;
  sites.set(addressA.parameterKey,{...site,publishedTarget:{...site.publishedTarget!,exportName:"Other"}});
  sources.set(addressA.consumerTemplateId,sites);
  expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...runtime,
    geometryInputAuthoredOccurrenceSitesByRuntimeElementId:sources}},a.target)).toBeNull();
  const swapped=new Map(runtime.geometryInputTargetsByRuntimeElementId);
  swapped.set(addressA.consumerTemplateId,new Map([[addressA.parameterKey,addressB.expectedTarget]]));
  expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...runtime,
    geometryInputTargetsByRuntimeElementId:swapped}},a.target)).toBeNull();
});

it("distinguishes repeated scalar references and rejects a changed index under the same template",()=>{
  const source=["nui 1","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10))","}","const N:number=L[1]#length + L[1]#length","point P=coordinate(x:N,y:0)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"scalar-proof:"+i])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing exact scalar document");
  const tokens=[...source.matchAll(/L\[1\]#length/g)];
  for(const [ordinal,match] of tokens.entries()){
    const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:match.index!+2});
    if(query.status!=="resolved")throw Error("Missing exact scalar site");
    const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
    expect(proof?.addresses[0]?.parameterKey).toEqual(JSON.stringify([ordinal?"right":"left","property"]));
    const versions=compiled.bindingVersions!,version=versions.versionsById.get(proof!.addresses[0]!.consumerTemplateId)!;
    if(version.kind!=="declare"||version.initializer?.kind!=="binary")throw Error("Missing exact scalar carrier");
    const side=ordinal?"right":"left";
    const node=version.initializer[side];
    if(node.kind!=="geometryProperty"||node.forGroupOccurrenceIndex?.kind!=="numberLiteral")throw Error("Missing index");
    const changed={...version,initializer:{...version.initializer,[side]:{...node,forGroupOccurrenceIndex:{...node.forGroupOccurrenceIndex,value:2}}}};
    const byId=new Map(versions.versionsById);byId.set(version.id,changed);
    expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,bindingVersions:{...versions,versionsById:byId}},query.target)).toBeNull();
    // Even a matching forged catalog and version map do not match the
    // original authored scalar-index tree.
    expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,bindingVersions:{...versions,versionsById:byId,
      versions:versions.versions.map(v=>v.id===version.id?changed:v)}},query.target)).toBeNull();
  }
});

it("rejects a same-name index binding swapped across Module instances and a wrong scalar AST path",()=>{
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10))","}","const N:number=L[I]#length + L[2]#length",
    "point P=coordinate(x:N,y:0)","}","instance A=M(I:0)","instance B=M(I:1)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"scalar-binding:"+i])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical Module document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[I]#length")+2});
  if(query.status!=="resolved")throw Error("Missing exact source index");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(2);
  const [first,second]=proof!.addresses;
  const versions=compiled.bindingVersions!,version=versions.versionsById.get(first!.consumerTemplateId)!;
  if(version.kind!=="declare"||version.initializer?.kind!=="binary"||version.initializer.left.kind!=="geometryProperty"||
      version.initializer.left.forGroupOccurrenceIndex?.kind!=="reference"||second!.expectedTarget.index?.kind!=="reference")throw Error("Missing Module index");
  const changed={...version,initializer:{...version.initializer,left:{...version.initializer.left,
    forGroupOccurrenceIndex:{...version.initializer.left.forGroupOccurrenceIndex,bindingId:second!.expectedTarget.index.bindingId}}}};
  const byId=new Map(versions.versionsById);byId.set(version.id,changed);
  expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,bindingVersions:{...versions,versionsById:byId,
     versions:versions.versions.map(v=>v.id===version.id?changed:v)}},query.target)).toBeNull();
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepareGeneratedOccurrenceInputInspection(proof!,prepared.input)).not.toBeNull();
  expect(prepareGeneratedOccurrenceInputInspection({...proof!,addresses:proof!.addresses.map(a=>({...a,parameterKey:JSON.stringify(["right","property"])}))},prepared.input)).toBeNull();
});

it("refuses malformed scalar child-path ordinals before sending an inspection",()=>{
  const source=["nui 1","for i in range(min:0,max:1,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10))","}",
    "const N:number=abs(L[0]#length)","point P=coordinate(x:N,y:0)"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:9},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"scalar-path:"+i])),stagedRootScalarReferenceRoles:true});
  if(!isLastGoodDslDocument(compiled))throw Error("Missing scalar carrier");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("L[0]#length")+2});
  if(query.status!=="resolved")throw Error("Missing exact scalar site");
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses[0]?.parameterKey).toEqual(JSON.stringify(["arg","0","property"]));
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepareGeneratedOccurrenceInputInspection(proof!,prepared.input)).not.toBeNull();
  for(const ordinal of ["","00","-0","0.0","0e0","+0","999999999999999999999"]){
    expect(prepareGeneratedOccurrenceInputInspection({...proof!,addresses:proof!.addresses.map(a=>({...a,parameterKey:JSON.stringify(["arg",ordinal,"property"])}))},prepared.input)).toBeNull();
  }
});

it.each(["root","module"] as const)("immutable geometry construction exact generated source paths (%s)",scope=>{
  const index=scope==="root"?"1":"I";
  const body=["for n in range(min:0,max:2,step:1){","point P=coordinate(x:n*10,y:20)","line L=segment(start:(n*10,0),end:(n*10,10+n))","}",
    `const A:line=L[${index}]`,`const B:point=P[${index}]`,`const C:point=offset(from:P[${index}],dx:1,dy:2)`,
    `const D:line=segment(start:P[${index}],end:P[2])`,`const E:line=if(true){L[${index}]}else{L[2]}`,
    `const F:point=coordinate(x:L[${index}]#length,y:distance(P[${index}],P[2]))`,
    `const G:point=coordinate(x:L[L[${index}]#length-10]#length,y:0)`,
    `const J:path=polyline(points:[P[${index}],P[2]],closed:false)`];
  const source=["nui 1",...(scope==="module"?["module M(I:number){",...body,"}","instance X=M(I:0)","instance Y=M(I:1)"]:body)].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:11};
  const parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`geometry-value:${i}`])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing document");
  const paths=[
    [["target","index"]],[["target","index"]],[["from","target","index"]],
    [["start","target","index"],["end","target","index"]],
    [["thenBranch","target","index"],["elseBranch","target","index"]],
    [["x","forGroupOccurrenceIndex"],["y","args","0","target","index"],["y","args","1","target","index"]],
    [["x","forGroupOccurrenceIndex"],["x","forGroupOccurrenceIndex","left","forGroupOccurrenceIndex"]],
    [["points","0","target","index"],["points","1","target","index"]]
  ];
  for(const [i,line] of body.slice(4).entries()){
    const tokens=[...line.matchAll(/(?:L|P)\[/g)];
    for(const [j,token] of tokens.entries()){
      const position=source.indexOf(line)+token.index!;
      const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position});
      expect(query.status,`${scope}/${line}/${j}`).toBe("resolved");
      if(query.status!=="resolved")throw Error("Missing semantic selection");
      const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
      expect(proof?.addresses.length,`${scope}/${line}/${j}`).toBe(scope==="module"?2:1);
      expect(proof?.addresses.map(address=>JSON.parse(address.parameterKey))).toEqual(Array(scope==="module"?2:1).fill(paths[i]![j]));
      expect(proof?.addresses.every(address=>!!address.geometryValue&&!!address.expectedGeometryValueEntry)).toBe(true);
      for(const address of proof?.addresses??[]){
        const node=address.expectedGeometryValueEntry!.construction;
        expect(selectedGeometryValueGeneratedIndexAtPath(node,address.parameterKey)).toEqual({template:address.targetTemplateId,index:address.expectedTarget.index,sourceOrder:address.expectedTarget.targetSourceOrder});
        expect(selectedGeometryValueGeneratedIndexAtPath(node,JSON.stringify([...JSON.parse(address.parameterKey),"bogus"]))).toBeNull();
        expect(selectedGeometryValueGeneratedIndexAtPath(node,'["__proto__","index"]')).toBeNull();
      }
      expect(proveGeneratedOccurrenceInputSite({...snapshot,sourceRevision:12},compiled,query.target)).toBeNull();
    }
  }
});

it.each(["1","I"] as const)("immutable public alias proves only canonical lowered index (%s)",index=>{
  const source=["nui 1","module M(I:number){","for n in range(min:0,max:2,step:1){","line L=segment(start:(n*10,0),end:(n*10,10+n))","}",`export { Dynamic:L[${index}] }`,"}","instance A=M(I:1)","instance B=M(I:2)","const Alias:line=B.Dynamic"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:11},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`geometry-value-public:${i}`])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("B.Dynamic")+2});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")return;
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(1);
  expect(proof?.addresses[0]?.parameterKey).toBe(JSON.stringify(["target","index"]));
  expect(proof?.addresses[0]?.expectedGeometryValueEntry?.occurrence.instancePath).toEqual([]);
  expect(proof?.addresses[0]?.expectedTarget.index?.kind).toBe(index==="I"?"reference":"numberLiteral");
  if(index==="I"){
    const address=proof?.addresses[0];
    expect(address?.expectedTarget.index).toMatchObject({kind:"reference",bindingId:moduleParameterScalarBindingIdFor(["geometry-value-public:8"],"geometry-value-public:1","0")});
    const forgedCompiled={...compiled,geometryValueProgram:compiled.geometryValueProgram?.map(entry=>{
      if(entry.sourceStatementId!==address?.expectedGeometryValueEntry?.sourceStatementId||entry.construction.kind!=="reference"||entry.construction.target.kind!=="forGroupOccurrence")return entry;
      const target=entry.construction.target;
      if(target.index?.kind!=="reference")return entry;
      return {...entry,construction:{...entry.construction,target:{...target,index:{...target.index,bindingId:moduleParameterScalarBindingIdFor(["geometry-value-public:7"],"geometry-value-public:1","0")}}}};
    })};
    expect(proveGeneratedOccurrenceInputSite(snapshot,forgedCompiled,query.target)).toBeNull();
  }
});

it.each(["root","module","generated-module"] as const)("frame-local immutable alias proofs follow actual transparent consumer slots (%s)",scope=>{
  const body=["for n in range(min:0,max:2,step:1){","point P=coordinate(x:n*10,y:20)","}",
    "for j in range(min:0,max:1,step:1){","const V:point=P[j]","const W:point=V","line Use=segment(start:W,end:(80,0))","line Decoy=segment(start:P[j],end:(81,0))","}"];
  const source=["nui 1",...(scope==="root"?body:["module M(I:number){",...body,"}",...(scope==="module"?["instance X=M(I:0)","instance Y=M(I:1)"]:["for k in range(min:0,max:1,step:1){","instance X=M(I:k)","}"])])].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:11},parsed=parseDslSnapshot(snapshot,true);
  const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`geometry-value-frame:${i}`])),stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("P[j]")});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")return;
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(scope==="module"?2:1);
  const owners=proof?.addresses.map(a=>compiled.document.elements.find(e=>e.id===a.consumerTemplateId)?.name);
  expect(owners?.every(name=>name?.endsWith("Use"))).toBe(true);
  expect(proof?.addresses.every(a=>a.geometryValue===undefined&&a.parameterKey==="startPoint")).toBe(true);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepareGeneratedOccurrenceInputInspection(proof!,prepared.input)).not.toBeNull();
  const runtime=compiled.moduleGeometryRuntime!;
  const removed=new Map(runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId);
  for(const a of proof?.addresses??[])removed.delete(a.consumerTemplateId);
  const forged=proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...runtime,geometryInputAuthoredOccurrenceSitesByRuntimeElementId:removed}},query.target);
  expect(forged?.addresses.every(a=>a.geometryValue!==undefined)).toBe(true);
  const original=runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId!;
  const altered=new Map(original);
  const first=proof!.addresses[0]!,sourceReceipt=original.get(first.consumerTemplateId)?.get(first.parameterKey);
  const decoy=compiled.document.elements.find(e=>e.name?.endsWith("Decoy"))!;
  const decoyReceipts=new Map(original.get(decoy.id));
  const decoyReceipt=decoyReceipts.get("startPoint")!;
  if(sourceReceipt?.immutableAliasOrigins){
    decoyReceipts.set("startPoint",{...decoyReceipt,immutableAliasOrigins:sourceReceipt.immutableAliasOrigins});
    altered.set(decoy.id,decoyReceipts);
    expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...runtime,geometryInputAuthoredOccurrenceSitesByRuntimeElementId:altered}},query.target)).toBeNull();
  }
});

it("conditional frame alias records both exact ordinary consumer slots, not an unexecuted synthetic value",()=>{
 const source=["nui 1","for n in range(min:0,max:2,step:1){","point P=coordinate(x:n*10,y:20)","}",
   "for j in range(min:0,max:1,step:1){","if(j>0){","const V:point=P[j]","line Use=segment(start:V,end:(80,0))","line Other=segment(start:V,end:(90,0))","}","}"].join("\n");
 const snapshot={normalizedSource:source,sourceRevision:11},parsed=parseDslSnapshot(snapshot,true);
 const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`geometry-value-conditional:${i}`])),stagedRootScalarReferenceRoles:true});
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing document");
 const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("P[j]")});
 expect(query.status).toBe("resolved");
 if(query.status!=="resolved")return;
 const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
 expect(proof?.addresses).toHaveLength(2);
 expect(proof?.addresses.every(a=>a.geometryValue===undefined&&a.parameterKey==="startPoint")).toBe(true);
 expect(new Set(proof?.addresses.map(a=>a.consumerTemplateId)).size).toBe(2);
});

it.each([false,true])("root graph frame alias consumes exact nested-provider slot with saved decoy=%s",async saved=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}
    =await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const id=documentIdFromHost("file:///alias/main.nui");
  const source=["nui 1",...(saved?['import "./lib.nui" as lib',"instance Foreign=lib::M()"]:[]),
    "for i in range(min:0,max:1,step:1){"," for j in range(min:0,max:1,step:1){",
    "  point P=coordinate(x:10+i*10+j,y:30)"," }","}",
    "for k in range(min:0,max:1,step:1){"," const RootLocalValue:point=P[k]",
    " line RootLocalValueUse=segment(start:RootLocalValue,end:(93,93))"," line Decoy=segment(start:P[k],end:(94,94))","}"].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:11};
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,...snapshot},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///alias/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),
      normalizedSource:"nui 1\nexport module M(){\nfor i in range(min:0,max:1,step:1){\npoint P=coordinate(x:100+i,y:30)\n}\n}"}})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:11,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing exact graph document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("const RootLocalValue:point=P[k]")+28});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")return;
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.site.sourceDocumentId).toBe(id);
  expect(proof?.addresses).toHaveLength(1);
  const address=proof!.addresses[0]!;
  expect(address.geometryValue).toBeUndefined();
  expect(compiled.document.elements.find(e=>e.id===address.consumerTemplateId)?.name).toBe("RootLocalValueUse");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepareGeneratedOccurrenceInputInspection(proof!,prepared.input)).not.toBeNull();
  const runtime=compiled.moduleGeometryRuntime!,original=runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId!;
  const decoy=compiled.document.elements.find(e=>e.name==="Decoy")!;
  const receipts=new Map(original),slots=new Map(receipts.get(decoy.id)),row=slots.get("startPoint")!;
  slots.set("startPoint",{...row,immutableAliasOrigins:original.get(address.consumerTemplateId)!.get(address.parameterKey)!.immutableAliasOrigins});
  receipts.set(decoy.id,slots);
  expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...runtime,geometryInputAuthoredOccurrenceSitesByRuntimeElementId:receipts}},query.target)).toBeNull();
});

it.each(["local","saved","nested-local","nested-saved"] as const)("transparent public generated alias proves actual consuming slot (%s)",async mode=>{
  const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}
    =await import("@nuinuicad/nui-language/workspace");
  const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
  const id=documentIdFromHost("file:///public-alias/main.nui"),saved=mode.endsWith("saved"),nested=mode.startsWith("nested");
  const provider=["export module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(n*10,0),end:(n*10,10+n))","}","export { Dynamic:L[I] }","}"];
  const body=[`instance A=${saved?"lib::":""}M(I:${nested?"K":"2"})`,`instance B=${saved?"lib::":""}M(I:0)`,
    "const V:line=A.Dynamic","const W:line=V","line Read=from(source:W)","line Decoy=from(source:A.Dynamic)","line Foreign=from(source:B.Dynamic)"];
  const source=["nui 1",...(saved?['import "./lib.nui" as lib']:provider),...(nested?["module Caller(K:number){",...body,"}","instance X=Caller(K:1)","instance Y=Caller(K:2)"]:body)].join("\n");
  const snapshot={normalizedSource:source,sourceRevision:11};
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,...snapshot},stagedAuthoredEndpoint:true,
    declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///public-alias/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),normalizedSource:["nui 1",...provider].join("\n")}})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:11,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing graph document");
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf("const V:line=A.Dynamic")+14});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")return;
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(nested?2:1);
  expect(proof?.addresses.every(a=>a.geometryValue===undefined&&compiled.document.elements.find(e=>e.id===a.consumerTemplateId)?.name==="Read")).toBe(true);
  expect(new Set(proof?.addresses.map(a=>a.targetTemplateId)).size).toBe(nested?2:1);
  // Transparent optimization may entirely omit this source value from the
  // executable program. The real lowered consumer receipt still proves it.
  const optimized={...compiled,geometryValueProgram:compiled.geometryValueProgram?.filter(entry=>entry.sourceStatementId!==proof!.site.statementId)};
  expect(proveGeneratedOccurrenceInputSite(snapshot,optimized,query.target)?.addresses).toEqual(proof?.addresses);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepareGeneratedOccurrenceInputInspection(proof!,prepared.input)).not.toBeNull();
  const runtime=compiled.moduleGeometryRuntime!,original=runtime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId!;
  const address=proof!.addresses[0]!,sourceReceipt=original.get(address.consumerTemplateId)!.get(address.parameterKey)!;
  const decoy=compiled.document.elements.find(e=>e.name==="Decoy")!;
  const receipts=new Map(original),slots=new Map(receipts.get(decoy.id));
  const [key,row]=[...slots][0]!;
  slots.set(key,{...row,immutableAliasOrigins:sourceReceipt.immutableAliasOrigins});receipts.set(decoy.id,slots);
  expect(proveGeneratedOccurrenceInputSite(snapshot,{...compiled,moduleGeometryRuntime:{...runtime,geometryInputAuthoredOccurrenceSitesByRuntimeElementId:receipts}},query.target)).toBeNull();
});

it.each(["root","module","saved-provider"] as const)("immutable onLine generated endpoint is tied to the constructor endpoint key (%s)",async scope=>{
 const {buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost}
   =await import("@nuinuicad/nui-language/workspace");
 const {createModuleRuntimeContext}=await import("@nuinuicad/nui-language");
 const id=documentIdFromHost("file:///onLine/root.nui");
 const lines=["for n in range(min:0,max:2,step:1){","line L=segment(start:(n*10,0),end:(n*10,10+n))","}"];
 const ref=scope==="saved-provider"?"A.Dynamic":scope==="module"?"L[I]":"L[1]";
 const values=[`const Start:point=onLine(from:${ref}#start,ratio:0.5)`,`const End:point=onLine(from:${ref}#end,ratio:0.5)`];
 const source=["nui 1",...(scope==="root"?[...lines,...values]:scope==="module"?["module M(I:number){",...lines,...values,"}","instance A=M(I:1)","instance B=M(I:2)"]:
   ['import "./lib.nui" as lib',"instance A=lib::M(I:1)",...values])].join("\n");
 const provider=["nui 1","export module M(I:number){",...lines,"export { Dynamic:L[1] }","}"].join("\n");
 const snapshot={normalizedSource:source,sourceRevision:11};
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,...snapshot},stagedAuthoredEndpoint:true,
   declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
    kind:"dependency-saved",documentId:documentIdFromHost("file:///onLine/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),normalizedSource:provider}})}});
 const artifact=graph.nodes.get(id)!.artifact;
 const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:11,
   stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing document");
 for(const endpoint of ["start","end"] as const){
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(`${ref}#${endpoint}`)});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")return;
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses).toHaveLength(scope==="module"?2:1);
  expect(proof?.addresses.every(a=>a.geometryValue&&a.parameterKey===JSON.stringify(["line","target","index"])&&
   a.expectedGeometryValueEntry?.construction.kind==="onLine"&&a.expectedGeometryValueEntry.construction.endpointKey===endpoint)).toBe(true);
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  expect(prepareGeneratedOccurrenceInputInspection(proof!,prepared.input)).not.toBeNull();
  const ids=new Set(proof?.addresses.map(a=>a.geometryValue?.occurrence.sourceStatementId));
  const forged={...compiled,geometryValueProgram:compiled.geometryValueProgram?.map(entry=>ids.has(entry.sourceStatementId)&&entry.construction.kind==="onLine"?
    {...entry,construction:{...entry.construction,endpointKey:endpoint==="start"?"end" as const:"start" as const}}:entry)};
  expect(proveGeneratedOccurrenceInputSite(snapshot,forged,query.target)).toBeNull();
 }
});

it("immutable onLine conditional branches retain their distinct endpoint slots",()=>{
 const source=["nui 1","for n in range(min:0,max:2,step:1){","line L=segment(start:(n*10,0),end:(n*10,10+n))","}",
   "const V:point=if(true){onLine(from:L[1]#start,ratio:0.5)}else{onLine(from:L[1]#end,ratio:0.5)}"].join("\n");
 const snapshot={normalizedSource:source,sourceRevision:11},parsed=parseDslSnapshot(snapshot,true);
 const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`onLine-branch:${i}`])),stagedRootScalarReferenceRoles:true});
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 for(const [endpoint,branch] of [["start","thenBranch"],["end","elseBranch"]] as const){
  const query=queryDslCanvasRevealSourceTarget({source:snapshot,compiled,position:source.indexOf(`L[1]#${endpoint}`)});
  expect(query.status).toBe("resolved");
  if(query.status!=="resolved")return;
  const proof=proveGeneratedOccurrenceInputSite(snapshot,compiled,query.target);
  expect(proof?.addresses[0]?.parameterKey).toBe(JSON.stringify([branch,"line","target","index"]));
 }
});
