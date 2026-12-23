import { expect,it } from "vitest";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { compileDslLayerVisibilityCandidate,planDslLayerVisibilityEdit,planDslLayerVisibilityOperation,readDslLocalPublicLayerResetWitness,resolveDslLocalPublicLayerResetTarget } from "@nuinuicad/nui-language";

it.each(["\n","\r\n"])("retired visibility editors cannot modify a Layer, its source binding or another declaration (%j)",async eol=>{
  const sourceText=["nui 1","const Flag:boolean=true","layer Ink","namespace N {","layer Ink","point P in Ink=coordinate(x:1,y:2)","}",
    "module M() {","layer Ink","line Edge in Ink=segment(start:(0,0),end:(5,0))","export { layer ink: layer Ink }","}",
    "instance I=M()"].join(eol);
  const compiled=compileFreshCanonicalText(sourceText).doc;
  expect(compiled.diagnostics).toEqual([]);
  const local=compiled.sourceLexicalNamespace!.layerDeclarations.filter(d=>d.name==="Ink");
  const instance=compiled.sourceLexicalNamespace!.allDeclarations.find(d=>d.name==="I"&&d.kind==="moduleInstance")!;
  const target={kind:"public" as const,reference:"I.ink",layerStatementId:local[2]!.statementId,instancePath:[instance.statementId]};
  const targets=[{kind:"default" as const},{kind:"name" as const,name:"Ink"},...local.map(d=>({kind:"declaration" as const,statementId:d.statementId})),target];
  for(const item of targets)for(const resetToDefault of [true,false]){
    const input={sourceText,sourceRevision:compiled.spans.sourceMap.sourceRevision,compiled};
    expect(planDslLayerVisibilityEdit({...input,target:item,visible:false,resetToDefault})).toBeNull();
    const operation={targets:[item],visible:false,resetToDefault};
    expect(planDslLayerVisibilityOperation({...input,operation})).toBeNull();
    expect(await compileDslLayerVisibilityCandidate(sourceText+"\nlayer default(visible:false)",compiled,{priorSourceText:sourceText,operation})).toBeNull();
  }
  expect(readDslLocalPublicLayerResetWitness(compiled,target)).toBeNull();
  expect(resolveDslLocalPublicLayerResetTarget(compiled,target,{configuration:{from:0,to:1}})).toBeNull();
  expect(compiled.spans.sourceMap.source).toBe(sourceText.replace(/\r\n/g,"\n"));
});
