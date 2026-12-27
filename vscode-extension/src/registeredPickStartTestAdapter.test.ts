import { describe, expect, it, vi } from "vitest";
import type { VscodeReferencePickStartRequest } from "../../src/vscode/referencePickProtocol";
import { compileDslDocument, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { referencePickTargetProofFor } from "../../src/vscode/referencePickProtocol";
import { runAndObserveRegisteredPickStart } from "./registeredPickStartTestAdapter";

// This direct adapter uses only its caller's transport and editor snapshot;
// no extensionTestFixture import or VS Code mock installation is needed.
const fixture=()=>{
  const normalizedSource = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint P = offset(from: A, dx: 1, dy: 2)\n";
  const document={uri:{toString:()=>"file:///direct.nui"},version:3,getText:()=>normalizedSource.replaceAll("\n","\r\n")};
  const compiled = compileDslDocument(normalizedSource);
  const source = { normalizedSource, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  const offset = normalizedSource.indexOf("from: A") + "from: ".length;
  const target = queryDslReferencePickTarget({source,position:offset,semantic:{sourceRevision:source.sourceRevision,compiled}});
  if (!target) throw Error("Expected a proven target");

  let active= document;
  const postMessage=vi.fn<(...args:unknown[])=>unknown>().mockResolvedValue(true);
  const showErrorMessage=vi.fn<(...args:unknown[])=>unknown>();
  const request:VscodeReferencePickStartRequest={
    type:"referencePickStartRequest",requestId:1,documentUri:document.uri.toString(),
    documentVersion:document.version,normalizedSourceOffset:offset,mode:"target-bound",targetProof:referencePickTargetProofFor(normalizedSource,target)
  };
  const run=(command:()=>unknown)=>runAndObserveRegisteredPickStart({
    postMessage,showErrorMessage,run:command,activeDocument:()=>active
  });
  return {document,request,postMessage,showErrorMessage,run,changeActive:()=>{active={...document};}};
};

describe("#3087 registered Pick direct adapter without another fixture's mocks",()=>{
  it("captures the caller's current normalized Source and forwards the actual wire packet",async()=>{
    const {run,postMessage,showErrorMessage,request}=fixture();
    const originalPost=postMessage.getMockImplementation(),originalError=showErrorMessage.getMockImplementation();
    expect(await run(()=>postMessage(request))).toBe(request);
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(request);
    expect(postMessage.getMockImplementation()).toBe(originalPost);
    expect(showErrorMessage.getMockImplementation()).toBe(originalError);
  });
  it.each(["URI","version","normalized offset","active document"] as const)("rejects a changed %s on the direct adapter",async mode=>{
    const {run,request,postMessage,changeActive,document}=fixture();
    if(mode==="URI")request.documentUri="file:///different.nui";
    if(mode==="version")request.documentVersion++;
    if(mode==="normalized offset")request.normalizedSourceOffset=document.getText().length; // Raw length includes CRLF extra units.
    const observed=run(()=>{
      if(mode==="active document")changeActive();
      return postMessage(request);
    });
    await expect(observed).rejects.toThrow();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(request);
  });
});
