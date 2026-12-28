import { statementBaseFields, statementVariantFields, scalarVariantFields, typedVariantFields, attributeFields, selectorFields, postfixFields, typedMatchArmFields, typedBuiltinArgumentFields } from "../../test-support/identifierAstFields";
import { identifierConstructionBase, identifierConstructionProofs, identifierBuiltinProofs, identifierStructuredProofs, identifierAdditionalStructuredProofs, identifierIndexedAndLocalProofs, type IdentifierConstructionProof } from "../../test-support/identifierConstructionProofs";
import { ledger, checkLedger, ordinaryProof, moduleParameterProof, generatedProof, literalProof, censusProof } from "../../test-support/identifierOperationLedger";
import { describe, expect, it } from "vitest";
import { authoredInventory } from "../../test-support/identifierAuthoredInventory";
import { compileDslDocument } from "./dslDocument";
import { queryDslDefinition } from "./dslDefinitionQuery";
import { queryDslReferences } from "./dslReferencesQuery";
import { parseDslSnapshot } from "./dslParser";
import { createDslSemanticOccurrenceIndex, dslSemanticIdentityKey, dslSemanticOccurrenceSet } from "./dslSemanticOccurrenceIndex";
import { analyzeModuleSemanticRename } from "../document/moduleSemanticRenameAnalysis";
import { canonicalModuleSemanticTarget, type ModuleSemanticTarget } from "./moduleSemanticEditor";
import { planDslRenameEditsResult } from "./dslRenameQuery";
import { compileSourceSemanticRenameCandidate } from "../document/sourceSemanticRenameCandidate";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex,
  documentIdFromHost, moduleDeclarationContributor, projectMultiDocumentModuleSemanticDocumentView, queryMultiDocumentDefinition, queryMultiDocumentReferences,
  savedSourceFingerprintFromHost, proveGraphImportAliasCandidate, createMultiDocumentModuleRenameDocumentProof, planMultiDocumentRename, querySourceIdentifierOperation, querySourceDefinitionOperationInIndex, querySourceReferencesOperationInIndex
} from "../workspace-entry";

const rootId = documentIdFromHost("root"), libraryId = documentIdFromHost("library");
const dependency = [
  "nui 1", "export module Maker(centerEnd: point) {",
  "  point Out = offset(from: centerEnd, dx: 3, dy: 0)", "  export { Out }", "}"
].join("\n");

const fixture = async (text: string, sameModuleIds = false) => {
  const source = { kind: "root-current" as const, documentId: rootId, normalizedSource: text, sourceRevision: 7 };
  const graph = await buildMultiDocumentImportGraph({
    root: source, stagedAuthoredEndpoint: true, declarationContributors: [moduleDeclarationContributor],
    ...(sameModuleIds ? {
      rootStatementIdByStatementIndex: new Map([[2, "same-local-module-id"]]),
      savedDependencyStatementIdsForDocument: () => new Map([[1, "same-local-module-id"]])
    } : {}),
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: libraryId, normalizedSource: dependency,
      savedSourceFingerprint: savedSourceFingerprintFromHost("identifier-ledger-v1")
    } }) }
  });
  const root = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(text, {
    preparsed: root.parsed, assignedStatementIds: root.statementIdByStatementIndex, sourceRevision: 7,
    stagedRootScalarReferenceRoles: true, moduleRuntimeContext: createModuleRuntimeContext(graph,
      analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  expect(compiled.diagnostics).toEqual([]);
  const index = buildMultiDocumentSemanticOccurrenceIndex({
    graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source, compiled })]
  });
  return { source, compiled, index, graph };
};

type Proof = { id: string; run: () => void | Promise<void> };
/** Independently expected exact physical source ranges for every identifier in
 * a construction signature, including reused operands, scalars and list leaves. */
const verifyConstructionProof = (proof: IdentifierConstructionProof) => {
  const text = (proof.base ?? identifierConstructionBase) + "\n" + proof.source;
  const source = { normalizedSource: text, sourceRevision: 7 };
  const parsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(text, {
    preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, "role:" + index])),
    sourceRevision: 7, stagedRootScalarReferenceRoles: true
  });
  expect(compiled.diagnostics).toEqual([]);
  const semantic = { sourceRevision: 7, sourceText: text, compiled };
  const tokens = new Set(proof.identifiers ?? [...proof.source.matchAll(/\b(?:N|Flag|S|Side|OffsetSide|CurveSide|Direction|Tangent|P|Q|R|Edge|Cross|Curve|Circle|OtherCircle|v)\b/g)].map(match => match[0]));
  expect(tokens.size).toBeGreaterThan(0);
  for (const token of tokens) {
    const ranges = [...text.matchAll(new RegExp("\\b" + token + "\\b", "g"))].map(match =>
      ({ from: match.index!, to: match.index! + token.length }));
    const [declaration, ...references] = ranges;
    if (!proof.identifiers) expect(references.length).toBeGreaterThan(0);
    if (proof.knownExternalGap?.includes(token)) {
      // Explicit independent open contract: report the absence, never use
      // this negative witness as a successful operation proof (#2983).
      for (const ref of references) expect(queryDslDefinition({source,semantic,position:ref.from})).toBeNull();
      expect(queryDslReferences({source,semantic,position:declaration!.from})).toBeNull();
      expect(planDslRenameEditsResult({source,semantic},declaration!.from,"Renamed"+token)).toMatchObject({status:"rejected"});
      continue;
    }
    for (const ref of references) {
      expect(queryDslDefinition({source, semantic, position: ref.from + Math.min(1, token.length - 1)}))
        .toEqual({ referenceRange: ref, declarationRange: declaration });
    }
    expect(queryDslReferences({source, semantic, position: declaration!.from}))
      .toEqual({ declarationRange: declaration, referenceRanges: references });
    const renamed = "Renamed" + token;
    const plan = planDslRenameEditsResult({source, semantic}, declaration!.from, renamed);
    if (proof.readOnly?.includes(token)) {
      expect(plan).toMatchObject({ status: "rejected" });
    } else {
      expect(plan).toMatchObject({
        status: "ok", plan: { edits: ranges.map(range => ({...range, expectedText: token, newText: renamed})) }
      });
    }
  }
};

const proofCases: readonly Proof[] = [
  ...[...identifierConstructionProofs, ...identifierBuiltinProofs, ...identifierStructuredProofs, ...identifierAdditionalStructuredProofs, ...identifierIndexedAndLocalProofs].map(proof => ({ id: proof.id, run: () => verifyConstructionProof(proof) })),

  { id: "direct-const-backed-public", run: () => {
    const proof = identifierAdditionalStructuredProofs.find(item => item.id === "structure.public-layer-and-direct-const")!;
    const text = proof.base + "\n" + proof.source;
    const source = {normalizedSource:text, sourceRevision:7};
    const parsed = parseDslSnapshot(source,true);
    const compiled = compileDslDocument(text,{sourceRevision:7,preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"direct:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic = {sourceRevision:7,sourceText:text,compiled};
    const decl=text.indexOf("Count"), use=text.lastIndexOf("Count");
    expect(queryDslDefinition({source,semantic,position:use+1})).toEqual({referenceRange:{from:use,to:use+5},declarationRange:{from:decl,to:decl+5}});
    expect(queryDslReferences({source,semantic,position:decl+1})).toEqual({declarationRange:{from:decl,to:decl+5},referenceRanges:[]});
    expect(queryDslReferences({source,semantic,position:use+1})).toEqual({declarationRange:{from:decl,to:decl+5},referenceRanges:[{from:use,to:use+5}]});
    for (const [at,name,alias,consumer] of [[decl,"RenamedCount","Count: RenamedCount","Shape.Count"],[use,"Count","RenamedCount: Count","Shape.RenamedCount"]] as const) {
      const plan=planDslRenameEditsResult({source,semantic},at+1,"RenamedCount");
      expect(plan.status).toBe("ok");
      if(plan.status !=="ok") throw Error("rename rejected");
      const result=[...plan.plan.edits].sort((a,b)=>b.from-a.from).reduce((value,edit)=>value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
      expect(result).toBe(text.replace("const Count:number=Width",alias).replace("  export {","  const "+name+":number=Width\n  export {").replace("Shape.Count",consumer));
    }
  } },
  { id: "fixed-schema-and-read-only-local", run: () => {
    const text = ["nui 1","const N:number=2","const Result:number=spreadAngle(length:N,spread:N)",
      "const Mode:choice(left,right)=@left","const Choice:number=match Mode { @left=>1 @right=>2 }",
      "style Ink {"," width:2px,", "}",
      "module M() {"," point P=coordinate(x:2,y:.x)","}",
      "instance Use=M()", "text Caption[Ink]=label(text:\"x\",anchor:(0,0),anchorPosition:@topLeft)"].join("\n");
    const source={normalizedSource:text,sourceRevision:7};
    const parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,
      assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"schema:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic={sourceRevision:7,sourceText:text,compiled};
    for (const [word,position] of [["spreadAngle",text.indexOf("spreadAngle")],["length",text.indexOf("length:")],
      ["left",text.indexOf("@left")+1],["left",text.lastIndexOf("@left")+1],["left",text.indexOf("choice(left")+7],
      ["width",text.indexOf("width:")],["topLeft",text.indexOf("@topLeft")+1]] as const) {
      expect(text.slice(position,position+word.length)).toBe(word);
      expect(queryDslDefinition({source,semantic,position})).toBeNull();
      expect(queryDslReferences({source,semantic,position})).toBeNull();
      expect(planDslRenameEditsResult({source,semantic},position,"Renamed")).toMatchObject({status:"rejected"});
    }
    const pos=text.indexOf(".x")+1,decl=text.indexOf("coordinate(x:")+"coordinate(".length;
    expect(queryDslDefinition({source,semantic,position:pos})).toEqual({referenceRange:{from:pos,to:pos+1},declarationRange:{from:decl,to:decl+1}});
    expect(queryDslReferences({source,semantic,position:pos})).toBeNull();
    expect(planDslRenameEditsResult({source,semantic},pos,"Renamed")).toMatchObject({status:"rejected"});
  } },
  { id: "geometry-property-schema-selector", run: () => {
    const proof=identifierIndexedAndLocalProofs.find(item=>item.id==="structure.indexed-geometry")!;
    const text=proof.base+"\n"+proof.source,source={normalizedSource:text,sourceRevision:7};
    const parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"selector:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic={sourceRevision:7,compiled,sourceText:text},position=text.lastIndexOf("#x")+1,declaration=text.indexOf("Mark");
    expect(queryDslDefinition({source,semantic,position})).toEqual({referenceRange:{from:position,to:position+1},declarationRange:{from:declaration,to:declaration+4}});
    expect(queryDslReferences({source,semantic,position})).toBeNull();
    expect(planDslRenameEditsResult({source,semantic},position,"Renamed")).toMatchObject({status:"rejected"});
  } },
  { id: "sewing-source-identities", run: () => {
    for (const name of ["Segment", "1本目"]) {
      const text = [
        "nui 1", "line Segment = segment(start:(0,0), end:(3,0))", "line Derived=from(source:Segment)",
        "panel Cut(outline:[base:Segment])", "panel Other(outline:[base:Derived])",
        "fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
        "assembly Toy(fabric:Cloth,front:A) {", "  piece A(panel:Cut)", "  piece B(panel:Other)",
        "  sew Edge(a:[A.base],b:[B.base])", "  chamber Main(parts:[A,B],pressurePa:100)", "}"
      ].join("\n").replaceAll("Segment", name);
      const source = { normalizedSource: text, sourceRevision: 7 };
      const compiled = compileDslDocument(text, { sourceRevision: 7 });
      expect(compiled.diagnostics).toEqual([]);
      const semantic = { sourceRevision: 7, compiled, sourceText: text };
      for (const [token, reader, count] of [
        [name, text.lastIndexOf(name), 3], ["Cut", text.lastIndexOf("Cut"), 2], ["base", text.indexOf("A.base") + 2, 2]
      ] as const) {
        const from = text.indexOf(token);
        const declarationRange = {from, to:from + token.length};
        const q = {source, semantic, position:reader};
        expect(queryDslDefinition(q)?.declarationRange).toEqual(declarationRange);
        expect(queryDslReferences(q)?.referenceRanges).toHaveLength(count-1);
        for (const position of [from, reader]) {
          const result = planDslRenameEditsResult({source,semantic}, position, "Changed");
          expect(result.status).toBe("ok");
          if (result.status === "ok") {
            expect(result.plan.edits).toHaveLength(count);
            expect(result.plan.edits.map(e=>e.from)).toContain(reader);
            expect(result.plan.edits.map(e=>e.from)).not.toContain(text.indexOf("B.base")+2);
          }
        }
      }
    }
  } },
  { id: "move-reflection-owner-gap", run: () => {
    const text=identifierConstructionBase+"\nmove Edge(from:P,to:Q,mirrorX:Flag)";
    const source={normalizedSource:text,sourceRevision:7},parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"reflection:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.transformationRecipes).toEqual(expect.arrayContaining([expect.objectContaining({operation:expect.objectContaining({kind:"move",mirrorX:false})})]));
    const position=text.lastIndexOf("Flag"),semantic={sourceRevision:7,compiled,sourceText:text};
    expect(queryDslDefinition({source,semantic,position})).toBeNull();
    expect(queryDslReferences({source,semantic,position})).toBeNull();
    expect(planDslRenameEditsResult({source,semantic},position,"Changed")).toMatchObject({status:"rejected"});
  } },
  { id: "retired-public-authoring", run: () => {
    const cases=["nui 1\ngroup Old {\npoint P=coordinate(x:0,y:0)\n}",
      "nui 1\npoint P=coordinate(x:0,y:0,enabled:true)",
      "nui 1\npoint P=coordinate(x:0,y:0,visible:true)",
      "nui 1\npoint P=coordinate(x:0,y:0)\nline L=segment(start:P,end:(2,0))\nmove L as Stage(from:P,to:P)"];
    for (const text of cases) {
      const source={normalizedSource:text,sourceRevision:8};
      const parsed=parseDslSnapshot(source,true);
      const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:8,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"retired:"+i])),stagedRootScalarReferenceRoles:true});
      expect(compiled.diagnostics.some(d=>d.severity==="error")).toBe(true);
    }
  } },
  { id: "scoped-import-alias-rename", run: async () => {
    // The existing VS Code #2351 test separately verifies scoped alias
    // edits and capture rejection; this Core proof verifies the exact
    // graph identity of the same admitted scope (including a Record type).
    for(const scoped of [false,true]){
    const text=["nui 1",...(scoped?["example {"]:[]),'  import "./lib.nui" as sample',
      "  const Value:sample::Options=sample::Options(width:2)","  point P=coordinate(x:Value.width,y:0)",...(scoped?["}"]:[])].join("\n");
    const lib="nui 1\nexport record Options(width:number)";
    const source={kind:"root-current" as const,documentId:rootId,normalizedSource:text,sourceRevision:7};
    const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:libraryId,normalizedSource:lib,savedSourceFingerprint:savedSourceFingerprintFromHost("scoped-import-record")}})}});
    const node=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(text,{sourceRevision:7,preparsed:node.parsed,assignedStatementIds:node.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics).toEqual([]);
    const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[projectMultiDocumentModuleSemanticDocumentView({source,compiled})]});
    const aliases=[...text.matchAll(/\bsample\b/g)].map(match=>match.index!);
    for(const from of aliases.slice(1)){
      const def=querySourceDefinitionOperationInIndex({source,compiled,index,position:from+1});
      expect(def?.target.range).toEqual({from:aliases[0],to:aliases[0]!+6});
      const member=querySourceDefinitionOperationInIndex({source,compiled,index,position:from+8});
      expect(member?.target).toMatchObject({source:{documentId:libraryId},range:{from:lib.indexOf("Options"),to:lib.indexOf("Options")+7}});
    }
    expect(querySourceReferencesOperationInIndex({source,compiled,index,position:aliases[1]!+1})?.references.map(location=>location.range))
      .toEqual(aliases.slice(1).map(from=>({from,to:from+6})));
    const edits=aliases.map(from=>({from,to:from+6,expectedText:"sample",newText:"preview"}));
    const changed=(selected:readonly typeof edits[number][])=>[...selected].reverse().reduce((value,edit)=>
      value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
    const statementId=node.imports[0]!.identity.localIdentity;
    expect(proveGraphImportAliasCandidate({compiled,statementId,name:"preview",edits,candidateSource:changed(edits)})).toBe(true);
    expect(proveGraphImportAliasCandidate({compiled,statementId,name:"preview",edits:edits.slice(0,2),candidateSource:changed(edits.slice(0,2))})).toBe(false);
    }
  } },
  { id: "saved-import-alias-and-reexport", run: async () => {
    const text=["nui 1",'import "./library.nui" as Library',"export Library::Maker",
      "point Anchor=coordinate(x:0,y:0)","instance Use=Library::Maker(centerEnd:Anchor)"].join("\n");
    const {source,compiled,index,graph}=await fixture(text);
    const alias=text.indexOf("Library"), occurrences=[text.indexOf("Library::"),text.lastIndexOf("Library::")];
    for(const from of occurrences) {
      const d=querySourceDefinitionOperationInIndex({source,compiled,index,position:from+1});
      expect(d?.target).toMatchObject({source:{documentId:rootId},range:{from:alias,to:alias+7}});
    }
    const refs=querySourceReferencesOperationInIndex({source,compiled,index,position:alias+1});
    expect(refs?.references.map(location=>location.range)).toEqual(occurrences.map(from=>({from,to:from+7})));
    expect(planDslRenameEditsResult({source,semantic:{sourceRevision:7,compiled}},alias+1,"Renamed")).toMatchObject({status:"rejected"});
    const aliasEdits=[alias,...occurrences].map(from=>({from,to:from+7,expectedText:"Library",newText:"Renamed"}));
    const candidate=aliasEdits.reduceRight((value,edit)=>value.slice(0,edit.from)+edit.newText+value.slice(edit.to),text);
    expect(proveGraphImportAliasCandidate({compiled,statementId:graph.nodes.get(rootId)!.artifact.imports[0]!.identity.localIdentity,
      name:"Renamed",edits:aliasEdits,candidateSource:candidate})).toBe(true);
    const maker=dependency.indexOf("Maker");
    const libraryRoot={kind:"root-current" as const,documentId:libraryId,normalizedSource:dependency,sourceRevision:8};
    const libraryGraph=await buildMultiDocumentImportGraph({root:libraryRoot,
      declarationContributors:[moduleDeclarationContributor],stagedAuthoredEndpoint:true,
      rootStatementIdByStatementIndex:graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex,
      loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
    const artifact=libraryGraph.nodes.get(libraryId)!.artifact;
    const libCompiled=compileDslDocument(dependency,{sourceRevision:8,preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(libraryGraph,analyzeMultiDocumentModuleSemantics(libraryGraph))});
    const libraryIndex=buildMultiDocumentSemanticOccurrenceIndex({graph:libraryGraph,documentViews:[
      projectMultiDocumentModuleSemanticDocumentView({source:libraryRoot,compiled:libCompiled})
    ]});
    const proveDocument=createMultiDocumentModuleRenameDocumentProof({graph,analysis:compiled.moduleRuntimeContext!.analysis,
      compiledByDocument:new Map([[rootId,compiled],[libraryId,libCompiled]])});
    const makerReferences=[text.indexOf("::Maker")+2,text.lastIndexOf("::Maker")+2];
    for(const from of makerReferences) {
      expect(querySourceDefinitionOperationInIndex({source,compiled,index,position:from+1})?.target)
        .toMatchObject({source:{documentId:libraryId},range:{from:maker,to:maker+5}});
      const reverseImporters={status:"complete" as const,indexes:[libraryIndex]};
      const refs=querySourceReferencesOperationInIndex({source,compiled,index,position:from+1,reverseImporters,
        compilerForSource: snapshot => snapshot.documentId===libraryId ? libCompiled : compiled});
      expect(refs?.references.filter(location=>location.source.documentId===rootId).map(location=>location.range))
        .toEqual(makerReferences.map(from=>({from,to:from+5})));
      const plan=planMultiDocumentRename({index,documentId:rootId,position:from+1,proveDocument,reverseImporters,newName:"Changed"});
      expect(plan.status).toBe("ok");
      if(plan.status!=="ok")throw Error("public rename was not proved");
      expect(plan.plan.documents).toEqual(expect.arrayContaining([
        expect.objectContaining({source:expect.objectContaining({documentId:rootId}),edits:makerReferences.map(from=>({from,to:from+5,expectedText:"Maker",newText:"Changed"}))}),
        expect.objectContaining({source:expect.objectContaining({documentId:libraryId}),edits:[{from:maker,to:maker+5,expectedText:"Maker",newText:"Changed"}]})
      ]));
    }
  } },
  { id: "shorthand-backed-public", run: () => {
    const text=["nui 1","module Maker() {","  point Origin=coordinate(x:2,y:3)","  export { Origin }","}",
      "instance Use=Maker()","point Read=offset(from:Use.Origin,dx:1,dy:2)"].join("\n");
    const source={normalizedSource:text,sourceRevision:7},parsed=parseDslSnapshot(source,true);
    const compiled=compileDslDocument(text,{preparsed:parsed,sourceRevision:7,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,"short:"+i])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    const semantic={sourceRevision:7,compiled,sourceText:text};
    const [backing, slot, use]=[...text.matchAll(/\bOrigin\b/g)].map(match=>match.index!);
    expect(queryDslDefinition({source,semantic,position:use!+1})?.declarationRange).toEqual({from:slot,to:slot!+6});
    expect(queryDslReferences({source,semantic,position:use!+1})?.referenceRanges).toEqual([{from:use,to:use!+6}]);
    for(const [position,expected] of [[backing,text.replace("point Origin","point Renamed").replace("export { Origin }","export { Origin: Renamed }")],
      [use,text.replace("export { Origin }","export { Renamed: Origin }").replace("Use.Origin","Use.Renamed")]] as const) {
      const plan=planDslRenameEditsResult({source,semantic},position!+1,"Renamed");
      expect(plan.status).toBe("ok");
      if(plan.status!=="ok")throw Error("rename rejected");
      expect([...plan.plan.edits].sort((a,b)=>b.from-a.from).reduce((s,e)=>s.slice(0,e.from)+e.newText+s.slice(e.to),text)).toBe(expected);
    }
  } },
  { id: censusProof, run: () => checkLedger(authoredInventory(), ledger, new Set(proofCases.map(proof => proof.id)), true) },
  { id: ordinaryProof, run: async () => {
    const text = "nui 1\npoint Base = coordinate(x: 4, y: 2)\npoint Use = offset(from: Base, dx: 1, dy: 0)";
    const { source, compiled, index } = await fixture(text);
    const declaration = text.indexOf("Base ="), reference = text.indexOf("from: Base") + "from: ".length;
    const input = { index, documentId: rootId, position: reference + 1 };
    expect(queryMultiDocumentDefinition(input)).toMatchObject({
      target: { range: { from: declaration, to: declaration + 4 } }, reference: { range: { from: reference, to: reference + 4 } }
    });
    expect(queryMultiDocumentReferences(input)).toMatchObject({
      declaration: { range: { from: declaration, to: declaration + 4 } },
      references: [{ range: { from: reference, to: reference + 4 } }]
    });
    expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, reference + 1, "Renamed"))
      .toMatchObject({ status: "ok", plan: { edits: [
        { from: declaration, to: declaration + 4, newText: "Renamed" },
        { from: reference, to: reference + 4, newText: "Renamed" }
      ] } });
  } },
  { id: moduleParameterProof, run: async () => {
    const text = [
      "nui 1", 'import "./lib.nui" as lib', "module Maker(centerEnd: point) {",
      "  point LocalOut = offset(from: centerEnd, dx: 1, dy: 0)", "  export { LocalOut }", "}",
      "module Caller() {", "  point center_bottom = coordinate(x:10,y:20)", "  namespace G {",
      "    instance Local = Maker(centerEnd: ::center_bottom)",
      "    instance Remote = lib::Maker(centerEnd: ::center_bottom)", "  }", "}", "instance Use = Caller()"
    ].join("\n");
    const { source, compiled, index, graph } = await fixture(text, true);
    const local = text.indexOf("Local = Maker(centerEnd") + "Local = Maker(".length;
    const remote = text.indexOf("Remote = lib::Maker(centerEnd") + "Remote = lib::Maker(".length;
    const param = text.indexOf("Maker(centerEnd") + "Maker(".length;
    const base = text.indexOf("center_bottom =");
    const at = (position: number) => querySourceDefinitionOperationInIndex({ index, compiled,source,position });
    // A matching revision number alone never proves that the same authored
    // Source and current compiler/index graph own this read-only result.
    expect(querySourceDefinitionOperationInIndex({ index,compiled,source:{...source,normalizedSource:text.replace("LocalOut","OtherOut")},position:local+1 })).toBeNull();
    expect(querySourceDefinitionOperationInIndex({ index,compiled,source:{...source,sourceRevision:8},position:local+1 })).toBeNull();
    const dependencyParam = dependency.indexOf("Maker(centerEnd") + "Maker(".length;
    const slotId = "module:parameter:same-local-module-id:0";
    const librarySource = { kind: "root-current" as const, documentId: libraryId, normalizedSource: dependency, sourceRevision: 8 };
    const libraryGraph = await buildMultiDocumentImportGraph({
      root: librarySource, declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true,
      rootStatementIdByStatementIndex: graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex,
      loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
    });
    const libArtifact = libraryGraph.nodes.get(libraryId)!.artifact;
    const libCompiled = compileDslDocument(dependency, { preparsed: libArtifact.parsed,
      assignedStatementIds: libArtifact.statementIdByStatementIndex, sourceRevision: 8, stagedRootScalarReferenceRoles: true,
      moduleRuntimeContext: createModuleRuntimeContext(libraryGraph, analyzeMultiDocumentModuleSemantics(libraryGraph, { stagedRootScalarReferenceRoles: true })) });
    const libraryIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: libraryGraph,
      documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: librarySource, compiled: libCompiled })] });
    // A compiler for another current root is not a substitute for the root
    // containing the selected occurrence, even when the parameter spelling
    // and its stable local slot ID coincide.
    expect(querySourceDefinitionOperationInIndex({index,compiled,source,position:remote+1,compilerForSource:()=>libCompiled})).toBeNull();

    for (const [offset, owner, ownerText, expectedFrom] of [
      [local, rootId, text, param], [remote, libraryId, dependency, dependencyParam]
    ] as const) {
      const expectedIdentity = { documentId: owner, localIdentity: slotId };
      expect(at(offset + 1)).toMatchObject({ identity: expectedIdentity, target: {
        source: { documentId: owner }, range: { from: expectedFrom, to: expectedFrom + 9 }
      } });
      expect(querySourceIdentifierOperation({ compiled, source, position: offset + 1 })).toMatchObject({
        status: "ready", identifier: { identity: expectedIdentity,
          occurrence: { source: { documentId: rootId }, range: { from: offset, to: offset + 9 } },
          declaration: { source: { documentId: owner }, range: { from: expectedFrom, to: expectedFrom + 9 } } }
      });
      const body = ownerText.indexOf("from: centerEnd") + "from: ".length;
      const refs = querySourceReferencesOperationInIndex({ index, compiled, source, position: offset + 1,
        reverseImporters: { status: "complete", indexes: [libraryIndex] },
        compilerForSource:target=>target.kind==="root-current"&&target.documentId===libraryId?libCompiled:compiled });
      expect(refs?.identity).toEqual(expectedIdentity);
      expect(refs?.references.map(ref => ({ documentId: ref.source.documentId, ...ref.range }))).toEqual(
        [{ documentId: rootId, from: offset, to: offset + 9 }, { documentId: owner, from: body, to: body + 9 }]
          .sort((a,b) => a.documentId.localeCompare(b.documentId) || a.from - b.from)
      );
      const rhs = offset + "centerEnd: ::".length;
      expect(at(rhs + 1)).toMatchObject({ target: { source: { documentId: rootId }, range: { from: base, to: base + 13 } } });
    }
    // Existing locally authorized rename must retain exactly three
    // parameter occurrences, even when the saved owner has the same
    // document-local statement identity. The runtime path is qualified.
    const ordinaryGraph = await fixture(text);
    const localRename = planDslRenameEditsResult({
      source: ordinaryGraph.source, semantic: { sourceRevision: 7, compiled: ordinaryGraph.compiled }
    }, local + 1, "LocalEnd");
    expect(localRename).toMatchObject({ status: "ok", plan: { edits: [
      { from: param, to: param + 9, newText: "LocalEnd" },
      { from: text.indexOf("from: centerEnd") + 6, to: text.indexOf("from: centerEnd") + 15, newText: "LocalEnd" },
      { from: local, to: local + 9, newText: "LocalEnd" }
    ] } });
    const collisionPlan=planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, local + 1, "LocalEnd");
    expect(collisionPlan).toMatchObject({ status: "ok", plan: { edits: [
      { from: param, to: param + 9, newText: "LocalEnd" },
      { from: text.indexOf("from: centerEnd") + 6, to: text.indexOf("from: centerEnd") + 15, newText: "LocalEnd" },
      { from: local, to: local + 9, newText: "LocalEnd" }
    ] } });
  } },
  { id: generatedProof, run: async () => {
    const text = [
      "nui 1", "module Piece() {", "  line dart = segment(start:(0,0),end:(10,0))",
      "  transformCopy open(startPoint:(0,0),endPoint:(20,0),parts:[upper:dart,Other:dart])",
      "  move [open.upper](from:(0,0),to:(0,5))",
      "  point Axis1 = coordinate(x:0,y:0)", "  point Axis2 = coordinate(x:0,y:30)",
      "  line Ref = mirrorCopy(axis1:Axis1,axis2:Axis2,baseLines:[open.upper])",
      "  const L: number = open.upper#length", "}", "instance Use = Piece()"
    ].join("\n");
    const { compiled, source } = await fixture(text);
    const starts = [text.indexOf("upper:dart"), text.indexOf("move [open.upper") + "move [open.".length,
      text.indexOf("baseLines:[open.upper") + "baseLines:[open.".length, text.indexOf("= open.upper#length") + "= open.".length];
    const index = createDslSemanticOccurrenceIndex(compiled);
    const declared = index.occurrences.find(occurrence => occurrence.kind === "declaration" && occurrence.from === starts[0]);
    if (!declared || declared.identity.kind !== "module") throw new Error("missing generated declaration");
    const same = index.occurrences.filter(occurrence => dslSemanticIdentityKey(occurrence.identity) === dslSemanticIdentityKey(declared.identity));
    expect(same.map(({ from, to }) => ({ from, to }))).toEqual(starts.map(from => ({ from, to: from + 5 })));
    expect(dslSemanticOccurrenceSet(index, declared.identity)).toMatchObject({
      status: "ready", declaration: { from: starts[0], to: starts[0]! + 5 },
      occurrences: starts.map(from => ({ from, to: from + 5 }))
    });
    for(const from of starts.slice(1)){
      expect(queryDslDefinition({source,position:from+1,semantic:{compiled,sourceRevision:source.sourceRevision}})).toEqual({
        referenceRange:{from,to:from+5},declarationRange:{from:starts[0]!,to:starts[0]!+5}
      });
    }
    const duplicate = { ...index, occurrences: [...index.occurrences, same[1]!] };
    expect(dslSemanticOccurrenceSet(duplicate, declared.identity)).toEqual({ status: "ambiguous" });
    const missing = { ...index, occurrences: index.occurrences.filter(item => item !== declared) };
    expect(dslSemanticOccurrenceSet(missing, declared.identity)).toEqual({ status: "missing" });
    for (const name of ["NewUpper", "dart"]) {
      let actualCandidate = "";
      const rename = analyzeModuleSemanticRename(text, compiled, declared.identity.target, name, {
        compileCandidate: (candidate, before) => {
          actualCandidate = candidate;
          return compileSourceSemanticRenameCandidate(candidate, before);
        }
      });
      const complete = starts.reduceRight((next, offset) => next.slice(0, offset) + name + next.slice(offset + 5), text);
      expect(rename).toMatchObject({ verdict: "ok" });
      expect(actualCandidate).toBe(complete);
      expect(actualCandidate).toContain("line dart =");
      expect(actualCandidate).toContain("Other:dart");
      const plan = planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, starts[0]! + 1, name);
      expect(plan).toMatchObject({ status: "ok", plan: { edits: starts.map(from => ({ from, to: from + 5, expectedText: "upper", newText: name })) } });
    }
    expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, starts[0]! + 1, "Other"))
      .toMatchObject({ status: "rejected", rejection: { reason: "same-scope-collision" } });
  } },
  { id: literalProof, run: async () => {
    const text = "nui 1\npoint Base = coordinate(x: 4, y: 2)";
    const { source, compiled, index } = await fixture(text);
    for (const position of [text.indexOf("point") + 1, text.indexOf("4,")]) {
      expect(queryMultiDocumentDefinition({ index, documentId: rootId, position })).toBeNull();
      expect(queryMultiDocumentReferences({ index, documentId: rootId, position })).toBeNull();
      expect(planDslRenameEditsResult({ source, semantic: { sourceRevision: 7, compiled } }, position, "No")).toMatchObject({ status: "rejected" });
    }
  } }
];

describe("#2943 independent identifier role inventory and migration ledger", () => {
  for (const proof of proofCases) it(proof.id, proof.run);
  it("binds every AST field classification to an existing role or an explicit non-identifier carrier", () => {
    const rows = authoredInventory(), ids = new Set(rows.map(row=>row.id));
    const nonIdentifiers = new Set(["metadata","runtime metadata","resolved identity","schema","retired","draft marker (no identifier)"]);
    const registryCarriers: Record<string,string[]> = {
      "statement declaration name":["statement.element.name","statement.typedDeclaration.name","statement.moduleDefinition.name","statement.geometrySet.name"],
      "style-reference":["statement.element.style","statement.geometrySetApply.style-reference"],
      "layer-reference":["statement.element.layer","statement.geometrySetApply.layer-reference"],
      "argument registry":["argument."],"generated argument registry":["generated."],"structured argument registry":["special."],
      "exportEntryField":["exportEntryField."],"moduleParameterField":["moduleParameterField."],"recordField":["recordField."],
      "modifierPropertyField":["modifierPropertyField."],"instanceOptionField":["instanceOptionField."],"moduleArgumentField":["moduleArgumentField."],
      "intervalPartField":["intervalPartField."],"sourcePartField":["sourcePartField."],"carryField":["carryField."],
      "matchArmField":["matchArmField."],"namedArgField":["namedArgField."],"positionalArgField":["positionalArgField."],
      "builtin.nameOf":["builtin.nameOf."]
    };
    const hasRole=(role:string)=>ids.has(role)||(role.endsWith(".")&&rows.some(row=>row.id.startsWith(role)));
    const classify=(prefix:string,field:string,value:string)=>{
      if(nonIdentifiers.has(value))return;
      const carriers=registryCarriers[value];
      if(carriers&&carriers.every(hasRole))return;
      for(const role of value.split(" ")){
        if(registryCarriers[role]?.every(hasRole))continue;
        if(!ids.has(role)&&!ids.has(prefix+"."+role))throw Error("unclassified AST field: "+prefix+"."+field+" -> "+role);
      }
    };
    const check=(prefix:string,table:Record<string,string>)=>Object.entries(table).forEach(([field,role])=>classify(prefix,field,role));
    for(const [family,variants] of [["statement",statementVariantFields],["scalar",scalarVariantFields],["typed",typedVariantFields]] as const)
      for(const [kind,fields] of Object.entries(variants))check(family+"."+kind,fields);
    check("statement",statementBaseFields);
    check("argument",attributeFields);
    check("statement.geometrySet",selectorFields);
    check("scalar.referenceAccess",postfixFields.member);
    check("scalar.referenceAccess",postfixFields.index);
    check("typed.valueMatch",typedMatchArmFields);
    for(const fields of Object.values(typedBuiltinArgumentFields))check("typed.call",fields);
    expect(()=>classify("scalar.call","future","missingRole")).toThrow("unclassified AST field");
  });
  it("detects additions, changes, omissions, and unregistered evidence instead of inheriting a passing family", () => {
    const inventory = authoredInventory(), ids = new Set(proofCases.map(proof => proof.id));
    expect(new Set(proofCases.map(proof => proof.id)).size).toBe(proofCases.length);
    expect(() => checkLedger([...inventory, { id: "argument.point.coordinate.future", shape: "number/-/future" }], ledger, ids)).toThrow("missing role");
    expect(() => checkLedger([...inventory, { id: "moduleArgumentField.future", shape: "reference" }], ledger, ids)).toThrow("missing role");
    expect(() => checkLedger(inventory, ledger.slice(1), ids)).toThrow("missing role");
    expect(() => checkLedger(inventory, [...ledger, ledger[0]!], ids)).toThrow("duplicate ledger role");
    expect(() => checkLedger(inventory.map((role, i) => i === 0 ? { ...role, shape: "new" } : role), ledger, ids)).toThrow("changed role");
    expect(() => checkLedger(inventory, ledger, new Set([...ids].filter(id => id !== generatedProof)))).toThrow("missing verification");
    expect(() => checkLedger(inventory, ledger.map((row, i) => i === 0 ? {
      ...row, operations: { ...row.operations, rename: { ...row.operations.rename, reason: "" } }
    } : row), ids)).toThrow("missing operation disposition");
    expect(() => checkLedger(inventory, ledger.map((row, i) => i === 0 ? {
      ...row, operations: { ...row.operations, rename: { status: "shared-proven", reason: "not actually tested", evidence: censusProof } }
    } : row), ids)).toThrow("missing operation verification");
    expect(() => checkLedger(inventory, ledger.map((row,i)=>i===0?{
      ...row,operations:{...row.operations,rename:{status:"shared-proven",reason:"unrelated passing proof",evidence:generatedProof}}
    }:row),ids)).toThrow("missing operation verification");
    expect(() => checkLedger(inventory, ledger.map(row=>row.id==="typed.loopMember.binder"?{
      ...row,operations:{...row.operations,rename:{status:"shared-proven",reason:"a lexical iteration-only proof does not test selected occurrence member rename",evidence:"control.for"}}
    }:row),ids)).toThrow("missing operation verification");
    expect(() => checkLedger(inventory, ledger, ids, true)).not.toThrow();
    expect(() => checkLedger(inventory, ledger.map((row, i) => i === 0 ? { ...row, operations: { ...row.operations, rename: { ...row.operations.rename, status: "migration-needed" } } } : row), ids, true)).toThrow("unmigrated role");
  });
});

// A self-document token is not foreign, but an explicit contradictory owner
// or ordinal must never collapse just because its local ID is equal.
it("#3000 canonicalizes only proven current-document Module slots", async () => {
  const text = ["nui 1", 'import "./library.nui" as lib', "module Local(Width: number) {",
    "point Out=coordinate(x:Width,y:0)", "export { Public: Out }", "}", "instance Shape=Local(Width:2)"].join("\n");
  const { compiled } = await fixture(text);
  const definition = compiled.moduleSemanticAnalysis!.definitions.find(item=>item.name==="Local")!;
  const slot = definition.sourceExportEntries!.find(item=>item.name==="Public")!;
  const local: ModuleSemanticTarget = { kind: "moduleExportSlot", moduleStatementId: definition.statementId,
    statementId: slot.blockStatementId, entryIndex: slot.entryIndex };
  expect(canonicalModuleSemanticTarget(compiled, { ...local, documentId: rootId })).toEqual(local);
  const foreign = { ...local, documentId: libraryId };
  const wrongOrdinal = { ...local, documentId: rootId, entryIndex: slot.entryIndex+1 };
  expect(canonicalModuleSemanticTarget(compiled, foreign)).toBe(foreign);
  expect(canonicalModuleSemanticTarget(compiled, wrongOrdinal)).toBe(wrongOrdinal);
  const parameter: ModuleSemanticTarget = { kind: "moduleParameter", slot: { definitionStatementId: definition.statementId, parameterIndex: 0 } };
  expect(canonicalModuleSemanticTarget(compiled, { ...parameter, documentId: rootId })).toEqual(parameter);
  const wrongParameter = { ...parameter, documentId: rootId, slot: { ...parameter.slot, parameterIndex: 1 } };
  expect(canonicalModuleSemanticTarget(compiled, wrongParameter)).toBe(wrongParameter);
  const contradicted = { ...parameter, documentId: rootId, slot: { ...parameter.slot, definitionIdentity: { documentId: libraryId, localIdentity: definition.statementId } } };
  expect(canonicalModuleSemanticTarget(compiled, contradicted)).toBe(contradicted);
});
