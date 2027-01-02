/** Passive capture in an explicitly isolated ExtensionMode.Test Host only.
 * Timestamps are in the Extension Host clock, never compared to Webview time.
 */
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
