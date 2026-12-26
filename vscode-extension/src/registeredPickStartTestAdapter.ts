import { observeRegisteredPickStart } from "./registeredPickStartObserver";
import { registerReleasingTestCleanup } from "./registeredTestCleanup";

type ObserverRegistration=Parameters<typeof observeRegisteredPickStart>[0];
type CurrentDocument={version:number;uri: {toString:()=>string};getText:()=>string};

/** Adapt the actual transport and active document of either registered Host
 * fixture without importing another fixture's VS Code mocks or lifecycle. */
export const runAndObserveRegisteredPickStart=({
  postMessage,showErrorMessage,run,options,activeDocument
}:Pick<ObserverRegistration,"postMessage"|"showErrorMessage"|"run"|"options">&{
  activeDocument:()=>CurrentDocument|undefined;
})=>{
  const document=activeDocument();
  const version=document?.version,rawSource=document?.getText();
  return observeRegisteredPickStart({
    postMessage,showErrorMessage,run,options,registerCleanup:registerReleasingTestCleanup,
    ...(document&&version!==undefined&&rawSource!==undefined?{expectedSource:{
      documentUri:document.uri.toString(),documentVersion:version,normalizedSource:rawSource.replace(/\r\n/g,"\n"),
      isCurrent:()=>activeDocument()===document&&document.version===version&&document.getText()===rawSource
    }}:{})
  });
};
