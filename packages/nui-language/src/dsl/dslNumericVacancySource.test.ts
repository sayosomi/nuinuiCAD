import { expect,it } from "vitest";
import { analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor } from "../workspace-entry";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { compileDslDocument } from "./dslDocument";
import { numericVacancySlotsFor } from "./dslNumericVacancySource";
it.each(["point Reader=coordinate(x:,y:3)","const N:number="].flatMap(line=>["example","module"].map(scope=>({scope,line}))))("projects only the typed empty cell $scope $line",async ({scope,line})=>{
 const body=["point A=coordinate(x:5,y:7)",line,...(line.startsWith("const")?["point Use=coordinate(x:N,y:1)"]:[])];
 const normalizedSource=["nui 1",...(scope==="module"?["module Part() {",...body,"}","example {","instance First=Part()","instance Second=Part()","}"]:["example {",...body,"}"])].join("\n");
 const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:documentIdFromHost("file:///numeric-vacancy/root.nui"),sourceRevision:25,normalizedSource},loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})},declarationContributors:[moduleDeclarationContributor]});
 const parsed=graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
 const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
 const compiled=compileDslDocument(normalizedSource,{sourceRevision:25,moduleRuntimeContext:context,preparsed:parsed,stagedRootScalarReferenceRoles:true});
 expect(numericVacancySlotsFor(parsed,3)).toHaveLength(1);
 expect(compiled.document).toBeNull();
 expect(compiled.graphUnassignedReferenceTargets?.get(3)).toMatchObject([{numericVacancy:true,role:"numericPropertyBase"}]);
 expect(compiled.unassignedReferenceDraft?.compiled.document?.elements.map(x=>x.name)).toEqual(scope==="module"?["First","A","Second","A"]:["A"]);
});
