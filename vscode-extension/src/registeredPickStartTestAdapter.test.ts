import { describe, expect, it, vi } from "vitest";
import type { VscodeReferencePickStartRequest } from "../../src/vscode/referencePickProtocol";
import { runAndObserveRegisteredPickStart } from "./registeredPickStartTestAdapter";

// This direct adapter uses only its caller's transport and editor snapshot;
// no extensionTestFixture import or VS Code mock installation is needed.
const fixture=()=>{
  const document={uri:{toString:()=>"file:///direct.nui"},version:3,getText:()=>"nui 1\r\n"};
  let active= document;
  const postMessage=vi.fn<(...args:unknown[])=>unknown>().mockResolvedValue(true);
  const showErrorMessage=vi.fn<(...args:unknown[])=>unknown>();
  const request:VscodeReferencePickStartRequest={
    type:"referencePickStartRequest",requestId:1,documentUri:document.uri.toString(),
    documentVersion:document.version,normalizedSourceOffset:6,mode:"browse",targetProof:null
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
    const {run,request,postMessage,changeActive}=fixture();
    if(mode==="URI")request.documentUri="file:///different.nui";
    if(mode==="version")request.documentVersion++;
    if(mode==="normalized offset")request.normalizedSourceOffset=7; // 6 normalized bytes, 7 raw bytes.
    const observed=run(()=>{
      if(mode==="active document")changeActive();
      return postMessage(request);
    });
    await expect(observed).rejects.toThrow();
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(request);
  });
});
