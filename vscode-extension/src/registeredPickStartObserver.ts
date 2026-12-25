import type { vi } from "vitest";
import type { ExtensionToVscodeMessage } from "../../src/vscode/protocol";
import { referencePickGraphFreshness } from "../../src/vscode/referencePickGraphSnapshot";

type FixtureMock=ReturnType<typeof vi.fn>;
type Start = Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>;
type ExpectedSource = { documentUri:string; documentVersion:number; normalizedSource:string; isCurrent:()=>boolean };
export type RegisteredPickStartOptions={requireGraphSnapshot?:boolean};

type Registration = {
  postMessage: FixtureMock;
  showErrorMessage: FixtureMock;
  run:()=>unknown;
  registerCleanup:(cleanup:()=>void)=>()=>void;
  expectedSource?:ExpectedSource;
  options?:RegisteredPickStartOptions;
};

// Each panel owns one native feature's increasing request sequence. History
// can be cleared between commands; retain only the previous numeric epoch,
// weakly keyed by the actual transport mock (no request or fixture retention).
const lastObservedRequestId=new WeakMap<FixtureMock,number>();

const isPickPublication=(message:unknown):message is Start|Extract<ExtensionToVscodeMessage,{type:"referencePickCancelRequest"}>=>
  !!message&&typeof message==="object"&&"type" in message&&
  (message.type==="referencePickStartRequest"||message.type==="referencePickCancelRequest");

const validId=(id:unknown):id is number=>Number.isSafeInteger(id)&&Number(id)>0;

const errorMessage=(error:unknown)=>error instanceof Error?error.message:String(error);

/** Observe the actual forwarded, newly published request and invocation outcome.
 * A command may return before its native proof; publication can also occur
 * synchronously or reentrantly inside transport. The enclosing test owns the
 * only deadline, including when the command itself never settles. */
export const observeRegisteredPickStart=({
  postMessage,showErrorMessage,run,registerCleanup,expectedSource,options
}:Registration):Promise<Start>=>{
  const originalPost=postMessage.getMockImplementation() as ((...args:unknown[])=>unknown)|undefined;
  const originalError=showErrorMessage.getMockImplementation() as ((...args:unknown[])=>unknown)|undefined;
  let previous=lastObservedRequestId.get(postMessage)??0;
  for(const [message] of postMessage.mock.calls){
    if(isPickPublication(message)&&validId(message.requestId))previous=Math.max(previous,message.requestId);
  }
  lastObservedRequestId.set(postMessage,previous);
  let settled=false,commandDone=false,transportDone=false;
  let request:Start|undefined;
  let resolve!: (request:Start)=>void;
  let reject!: (error:Error)=>void;
  let releaseCleanup=()=>{};
  const result=new Promise<Start>((ok,fail)=>{resolve=ok;reject=fail;});
  // A timed-out test may cease awaiting its fixture before cleanup runs.
  // Attach a rejection consumer without changing the promise returned to it.
  void result.catch(()=>{});

  const finish=(error?:Error)=>{
    if(settled)return;
    settled=true;
    releaseCleanup();
    // mockImplementation accepts undefined to recover a plain vi.fn; do not
    // reset the mock (that would destroy the actual publication/call oracle).
    if(postMessage.getMockImplementation()===observePost)postMessage.mockImplementation(originalPost!);
    if(showErrorMessage.getMockImplementation()===observeError)showErrorMessage.mockImplementation(originalError!);
    if(error)reject(error);
    else resolve(request!);
  };
  const fail=(message:string)=>finish(Error(message));
  const current=()=>!expectedSource||expectedSource.isCurrent();
  const maybeFinish=()=>{
    if(!request||!commandDone||!transportDone||settled)return;
    if(!current()){fail("Source changed before Pick start publication completed");return;}
    finish();
  };
  const invalidStart=(message:Start):string|null=>{
    if(!validId(message.requestId)||typeof message.documentUri!=="string"||!message.documentUri||
        !Number.isSafeInteger(message.documentVersion)||message.documentVersion<0||
        !Number.isSafeInteger(message.normalizedSourceOffset)||message.normalizedSourceOffset<0)
      return "Invalid registered Pick start identity";
    if(message.mode!==undefined&&message.mode!=="target-bound"&&message.mode!=="browse")
      return "Invalid registered Pick start mode";
    if(expectedSource&&(!current()||message.documentUri!==expectedSource.documentUri||
        message.documentVersion!==expectedSource.documentVersion))
      return "Pick start publication does not own the current Source";
    const source=expectedSource?.normalizedSource??message.graphSnapshot?.source?.normalizedSource;
    if(typeof source==="string"&&message.normalizedSourceOffset>source.length)
      return "Pick start offset is outside the current Source";
    if(message.mode==="browse"?message.targetProof!==null:!message.targetProof)
      return "Pick start publication has incompatible target proof";
    const graph=message.graphSnapshot;
    if(!graph)return options?.requireGraphSnapshot?"Expected a registered Pick graph snapshot":null;
    try{
      if(typeof source!=="string"||typeof graph.rootDocumentId!=="string"||!graph.rootDocumentId||
          !Number.isSafeInteger(graph.graphRevision)||graph.graphRevision<0||
          !Number.isSafeInteger(graph.source?.sourceRevision)||graph.source.sourceRevision<0||
          graph.result?.type!=="referencePickResult"||graph.result.status!=="started"||
          !Array.isArray(graph.result.candidateReferences)||!Array.isArray(graph.session?.candidates)||
          graph.session.mode!==(message.mode??"target-bound"))
        return "Invalid registered Pick graph publication";
      // Reuse the product's request/proof/source/graph consistency check.
      // This test observer has no independently presented Canvas graph; a
      // coherent publication therefore defers, rather than proving UI ready.
      if(referencePickGraphFreshness(message,source,undefined)!=="defer")
        return "Invalid registered Pick graph publication";
    }catch{
      // An untyped mock call can be structurally malformed, including a
      // nested proof. Reject it without throwing from the intercepted wire.
      return "Invalid registered Pick graph publication";
    }
    return null;
  };
  function observePost(this:unknown,...args:unknown[]){
    const message=args[0];
    const fresh=isPickPublication(message)&&(!validId(message.requestId)||message.requestId>previous);
    const isStart=fresh&&message.type==="referencePickStartRequest";
    if(fresh&&validId(message.requestId))lastObservedRequestId.set(postMessage,
      Math.max(lastObservedRequestId.get(postMessage)??0,message.requestId));
    // Reserve the identity before forwarding. The underlying transport
    // may synchronously post cancellation or another start.
    if(!settled&&isStart){
      const reason=invalidStart(message);
      if(reason)fail(reason);
      else if(request)fail("Multiple new Pick start publications for one invocation");
      else request=message;
    }
    if(!settled&&fresh&&message.type==="referencePickCancelRequest"){
      if(!request||request.requestId===message.requestId)
        fail("Pick cancelled before publication completed");
      else fail("Unexpected new Pick cancellation during publication");
    }
    let sent:unknown;
    try{sent=originalPost?.apply(this,args);}
    catch(error){
      if(isStart)fail("Pick start transport error: "+errorMessage(error));
      throw error;
    }
    if(isStart&&!settled){
      // Observe the acknowledgement while returning the original result to
      // the actual producer unchanged (including synchronous booleans).
      void Promise.resolve(sent).then(delivered=>{
        if(settled)return;
        if(delivered!==true){fail("Pick start transport did not deliver publication");return;}
        transportDone=true;maybeFinish();
      },error=>fail("Pick start transport error: "+errorMessage(error)));
    }else if(isStart){
      // A reentrant cancellation or malformed frame can settle before the
      // original transport promise resolves/rejects.
      void Promise.resolve(sent).catch(()=>{});
    }
    return sent;
  }
  function observeError(this:unknown,...args:unknown[]){
    fail("Pick refused before publication: "+String(args[0]));
    return originalError?.apply(this,args);
  }
  postMessage.mockImplementation(observePost);
  showErrorMessage.mockImplementation(observeError);
  releaseCleanup=registerCleanup(()=>fail("Registered fixture finished before Pick start publication and command completion"));
  if(settled)releaseCleanup();
  // Observe both success and rejection even after publication/cleanup has
  // terminated the observer; never leave a command's asynchronous failure
  // as an unhandled rejection.
  void Promise.resolve().then(()=>settled?undefined:run()).then(outcome=>{
    if(settled)return;
    if(outcome===false){fail("Pick command refused invocation");return;}
    commandDone=true;maybeFinish();
  },error=>fail("Pick command error: "+errorMessage(error)));
  return result;
};
