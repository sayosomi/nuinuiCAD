import * as vscode from 'vscode';
import type { NumericCanvasScope } from '../../src/vscode/typeScriptCanvasActivation';
/** Passive capture in an explicitly isolated ExtensionMode.Test Host only.
 * Timestamps are in the Extension Host clock, never compared to Webview time.
 */
export function pairedNativeDragCaptureEnabled(context:Pick<vscode.ExtensionContext,"extensionMode">):boolean{
  return context.extensionMode!==undefined&&process.env.NUINUICAD_VSCODE_PAIRED_DRAG_CAPTURE==="1"&&context.extensionMode===vscode.ExtensionMode.Test;
}
export type PairedNativeDragHostRequest = Readonly<{
  side:"legacy"|"typescript";documentUri:string;version:number;operationId:number;requestReceivedAt:number;
}>;
export type PairedNativeDragHostRequestInput = Omit<PairedNativeDragHostRequest,"requestReceivedAt">;
export function createPairedNativeDragHostObservation(now:()=>number){
  const requests:PairedNativeDragHostRequest[]=[];
  return {
    observe(request:PairedNativeDragHostRequestInput){requests.push({...request,requestReceivedAt:now()})},
    read(){return requests.map(request=>({...request}))}
  };
}

export type PairedNativeDragHostInteractionStatus=Readonly<{documentUri:string;documentVersion:number;generation:number;numericEpoch:number;focused:boolean;visible:boolean;active:boolean;numericActive:boolean;scope?:NumericCanvasScope;ordinaryCurrent:boolean;pendingNativeEdit:boolean}>;
