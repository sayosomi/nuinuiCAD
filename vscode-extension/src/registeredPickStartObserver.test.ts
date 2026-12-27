import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionToVscodeMessage } from "../../src/vscode/protocol";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { compileDslDocument, parseDslSnapshot, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { referencePickTargetProofFor } from "../../src/vscode/referencePickProtocol";
import { startReferencePickSession } from "../../src/model/referencePickSession";
import { referencePickCandidates } from "../../src/model/referencePickCandidates";
import { evaluateElements } from "../../src/geometry/evaluate";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { observeRegisteredPickStart } from "./registeredPickStartObserver";

type Start = Extract<ExtensionToVscodeMessage,{type:"referencePickStartRequest"}>;
const uri="file:///registered.nui",documentVersion=4;
const normalizedSource=["nui 1","point A = coordinate(x: 0, y: 0)","point P = offset(from: A, dx: 1, dy: 2)"].join("\n");
const source={normalizedSource,sourceRevision:8};
const parsed=parseDslSnapshot(source,true);
const compiled=compileDslDocument(normalizedSource,{preparsed:parsed,stagedRootScalarReferenceRoles:true,
  assignedStatementIds:new Map(parsed.statements.map((_,index)=>[index,`observer:${index}`]))});
const offset=normalizedSource.lastIndexOf("from: A")+"from: ".length;
const target=queryDslReferencePickTarget({source,position:offset,semantic:{sourceRevision:source.sourceRevision,sourceText:normalizedSource,compiled}});
if(!target)throw Error("Missing authored target for protocol fixture");
const proof=referencePickTargetProofFor(normalizedSource,target);
if(!proof)throw Error("Missing authored proof for protocol fixture");
const start=(requestId=1,mode:Start["mode"]="target-bound"):Start=>{
  const browse=mode==="browse",sessionMode=browse?"browse":"target-bound";
  const snapshot={sourceRevision:source.sourceRevision,graphRevision:7,matchesCurrentSource:true,origin:"current" as const};
  const candidates=[{elementId:"A",actualGeometryInterface:"point" as const,options:[{kind:"geometry" as const,label:"A",reference:{base:"A"}}]}];
  return {
    type:"referencePickStartRequest",requestId,documentUri:uri,documentVersion,
    normalizedSourceOffset:offset,mode,targetProof:browse?null:structuredClone(proof),
    graphSnapshot:{
      documentUri:uri,documentVersion,rootDocumentId:uri,graphRevision:7,source:{...source},
      session:{mode:sessionMode,target:browse?null:structuredClone(target),candidates,
        draft:structuredClone(startReferencePickSession(browse?{expectedGeometryInterface:"path",role:"geometry",multiplicity:"single"}:target)),
        snapshot},
      result:{type:"referencePickResult",status:"started",requestId,documentUri:uri,documentVersion,
        targetProof:browse?null:structuredClone(proof),sessionMode,snapshot,
        candidateReferences:browse?[]:[{base:"A"}],...(browse?{browseReferences:[{base:"A"}]}:{})}
    }
  };
};
const cancel=(requestId=1)=>({type:"referencePickCancelRequest",requestId,documentUri:uri,documentVersion});
const deferred=<T>()=>{
  let resolve!:(value:T)=>void,reject!:(error:Error)=>void;
  const promise=new Promise<T>((ok,fail)=>{resolve=ok;reject=fail;});
  return {promise,resolve,reject};
};
const rig=()=>{
  const post=vi.fn<(...args:unknown[])=>unknown>().mockResolvedValue(true);
  const errors=vi.fn<(...args:unknown[])=>unknown>();
  const pending=new Set<()=>void>();
  const source={current:true};
  const registerCleanup=(cleanup:()=>void)=>{pending.add(cleanup);return()=>{pending.delete(cleanup);};};
  const observe=(run:()=>unknown,requireGraphSnapshot=true)=>observeRegisteredPickStart({
    postMessage:post,showErrorMessage:errors,run,registerCleanup,
    expectedSource:{documentUri:uri,documentVersion,normalizedSource,isCurrent:()=>source.current},
    options:{requireGraphSnapshot}
  });
  const cleanup=()=>{for(const callback of [...pending])callback();};
  return {post,errors,observe,pending,cleanup,source};
};
const tick=async()=>{await Promise.resolve();await Promise.resolve();await Promise.resolve();};

afterEach(()=>vi.useRealTimers());
describe("#3087 registered Pick publication observer",()=>{
  it("waits for a real publication delayed beyond the previous one-second poll",async()=>{
    vi.useFakeTimers();
    const {post,observe,pending}=rig(),packet=start();
    const original=post.getMockImplementation(),done=vi.fn(),legacyDeadline=vi.fn();
    const observed=observe(()=>{setTimeout(()=>post(packet),1250);});
    // The former fixed 1000ms poll deadline sees no real start.
    setTimeout(()=>legacyDeadline(post.mock.calls.find(([message])=>message===packet)),1000);
    void observed.then(done);
    await vi.advanceTimersByTimeAsync(1001);
    expect(legacyDeadline).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(done).not.toHaveBeenCalled();expect(pending.size).toBe(1);
    await vi.advanceTimersByTimeAsync(249);
    expect(await observed).toBe(packet);expect(done).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledExactlyOnceWith(packet);
    expect(post.getMockImplementation()).toBe(original);expect(pending.size).toBe(0);
  });

  it("installs listeners before synchronous and reentrant transport, then waits for command outcome",async()=>{
    const {post,errors,observe,pending}=rig(),packet=start(8),old=start(7);
    post(old);
    const command=deferred<void>(),transport=deferred<boolean>(),done=vi.fn();
    const other={type:"unrelated"};
    const forward=vi.fn((message:unknown,extra?:unknown)=>{
      if(message===packet){post(cancel(7));post(other,extra);return transport.promise;}
      return true;
    });
    post.mockImplementation(forward);
    const originalError=errors.getMockImplementation();
    const observed=observe(()=>{
      expect(post.getMockImplementation()).not.toBe(forward);
      expect(post(packet,"forwarded")).toBe(transport.promise);
      return command.promise;
    });
    void observed.then(done);
    await tick();
    expect(forward.mock.calls).toEqual([[packet,"forwarded"],[cancel(7)],[other,"forwarded"]]);
    expect(done).not.toHaveBeenCalled();
    transport.resolve(true);await tick();expect(done).not.toHaveBeenCalled();
    command.resolve();expect(await observed).toBe(packet);
    expect(post.getMockImplementation()).toBe(forward);
    expect(errors.getMockImplementation()).toBe(originalError);
    expect(pending.size).toBe(0);
  });

  it("waits for the original transport acknowledgement even after the command returns",async()=>{
    const {post,observe}=rig(),ack=deferred<boolean>(),packet=start();
    post.mockReturnValue(ack.promise);
    const done=vi.fn(),observed=observe(()=>{post(packet);});
    void observed.then(done);await tick();
    expect(done).not.toHaveBeenCalled();ack.resolve(true);
    expect(await observed).toBe(packet);
  });

  it("ignores delayed previous request/cancel even when the panel mock history was cleared",async()=>{
    const {post,observe,pending}=rig(),old=start(4),next=start(5),done=vi.fn();
    expect(await observe(()=>post(old))).toBe(old);
    post.mockClear();
    const observed=observe(()=>{post(old);post(cancel(4));});
    void observed.then(done);await tick();expect(done).not.toHaveBeenCalled();
    post(next);expect(await observed).toBe(next);
    expect(post.mock.calls).toEqual([[old],[cancel(4)],[next]]);
    expect(pending.size).toBe(0);
  });

  it("rejects genuine refusal, forwards the original error mock and restores both mocks",async()=>{
    const {post,errors,observe,pending}=rig();
    const originalPost=post.getMockImplementation(),originalError=vi.fn(()=>42);
    errors.mockImplementation(originalError);
    await expect(observe(()=>{expect(errors("refused","detail")).toBe(42);})).rejects.toThrow("Pick refused before publication: refused");
    expect(originalError).toHaveBeenCalledExactlyOnceWith("refused","detail");
    expect(post.getMockImplementation()).toBe(originalPost);expect(errors.getMockImplementation()).toBe(originalError);
    expect(pending.size).toBe(0);
  });

  it.each(["before start","after start","reentrant"])("rejects a genuine current cancellation %s",async(order)=>{
    const {post,observe,pending}=rig(),packet=start(),old=start(1),other=start(2);
    if(order==="before start")post(old);
    if(order==="reentrant")post.mockImplementation(message=>{
      if(message===packet)post(cancel());
      return true;
    });
    const original=post.getMockImplementation();
    await expect(observe(()=>{
      if(order==="before start")post(cancel(other.requestId));
      else if(order==="after start"){post(packet);post(cancel());}
      else post(packet);
    })).rejects.toThrow("Pick cancelled before publication completed");
    expect(post.getMockImplementation()).toBe(original);expect(pending.size).toBe(0);
  });

  it.each(["false","rejected","throw","missing"])("rejects transport %s while retaining the producer's return semantics",async mode=>{
    const {post,observe,pending}=rig(),packet=start();
    const rejected=Error("broken wire");
    if(mode==="false")post.mockResolvedValue(false);
    if(mode==="rejected")post.mockImplementation(()=>Promise.reject(rejected));
    if(mode==="throw")post.mockImplementation(()=>{throw rejected;});
    if(mode==="missing")post.mockImplementation(undefined!);
    const original=post.getMockImplementation();
    await expect(observe(()=>{
      // Some actual producers await transport, others intentionally do not.
      if(mode==="throw"){expect(()=>post(packet)).toThrow("broken wire");return;}
      void post(packet);
    })).rejects.toThrow(mode==="throw"||mode==="rejected"?"Pick start transport error: broken wire":"Pick start transport did not deliver publication");
    expect(post.getMockImplementation()).toBe(original);expect(pending.size).toBe(0);
  });

  it.each(["throw","reject","after start","false"])("does not mistake publication for a successful %s command",async mode=>{
    const {post,observe,pending}=rig(),packet=start();
    await expect(observe(()=>{
      if(mode==="throw")throw Error("command failed");
      if(mode==="reject")return Promise.reject(Error("command failed"));
      post(packet);
      return mode==="false"?false:Promise.reject(Error("command failed"));
    })).rejects.toThrow(mode==="false"?"Pick command refused invocation":"Pick command error: command failed");
    expect(pending.size).toBe(0);
  });

  it.each(["missing graph","wrong request","wrong source","wrong version","rejected result","missing target proof"])(
    "cannot turn malformed or noncurrent %s into a successful new frame",async mode=>{
      const {post,observe,pending}=rig(),packet=start();
      if(mode==="missing graph")delete packet.graphSnapshot;
      if(mode==="wrong request")packet.graphSnapshot!.result.requestId=2;
      if(mode==="wrong source")packet.graphSnapshot!.source.normalizedSource="stale";
      if(mode==="wrong version")packet.documentVersion++;
      if(mode==="rejected result")Object.assign(packet.graphSnapshot!.result,{status:"rejected"});
      if(mode==="missing target proof")packet.targetProof=null;
      await expect(observe(()=>{post(packet);})).rejects.toThrow();
      expect(post).toHaveBeenCalledExactlyOnceWith(packet);expect(pending.size).toBe(0);
    });

  it.each([
    ["invalid mode",(packet:Start)=>Object.assign(packet,{mode:"not-mode"})],
    ["wrong result discriminant",(packet:Start)=>Object.assign(packet.graphSnapshot!.result,{type:"nonsense"})],
    ["different result proof",(packet:Start)=>{packet.graphSnapshot!.result.targetProof=null;}],
    ["different result proof range",(packet:Start)=>{packet.graphSnapshot!.result.targetProof!.range.from++;}],
    ["bad offset",(packet:Start)=>{packet.normalizedSourceOffset=normalizedSource.length+1;}],
    ["wrong session mode",(packet:Start)=>{packet.graphSnapshot!.session.mode="browse";}],
    ["wrong result mode",(packet:Start)=>{packet.graphSnapshot!.result.sessionMode="browse";}],
    ["wrong graph revision",(packet:Start)=>{packet.graphSnapshot!.graphRevision++;}],
    ["wrong source revision",(packet:Start)=>{packet.graphSnapshot!.source.sourceRevision++;}],
    ["wrong session proof",(packet:Start)=>{packet.graphSnapshot!.session.target!.range.from++;}],
    ["malformed nested proof",(packet:Start)=>{Object.assign(packet.graphSnapshot!.result.targetProof!,{sourceAnchor:null});}],
    ["missing draft",(packet:Start)=>{Reflect.deleteProperty(packet.graphSnapshot!.session,"draft");}],
    ["inactive draft",(packet:Start)=>{packet.graphSnapshot!.session.draft.status="confirmed";}],
    ["missing draft references",(packet:Start)=>{Reflect.deleteProperty(packet.graphSnapshot!.session.draft,"draftReferences");}],
    ["wrong draft interface",(packet:Start)=>{packet.graphSnapshot!.session.draft.expectedGeometryInterface="path";}],
    ["wrong draft role",(packet:Start)=>{packet.graphSnapshot!.session.draft.role="numericPropertyBase";}],
    ["wrong draft multiplicity",(packet:Start)=>{packet.graphSnapshot!.session.draft.multiplicity="multiple";}],
    ["malformed draft reference",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.draft,{draftReferences:[null]});}],
    ["missing occurrence owner",(packet:Start)=>{Reflect.deleteProperty(packet.graphSnapshot!.session.draft,"occurrenceDraft");}],
    ["mismatched occurrence projection",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.draft,{draftReferences:[{base:"A"}]});}],
    ["missing session snapshot",(packet:Start)=>{delete packet.graphSnapshot!.session.snapshot;}],
    ["divergent session snapshot",(packet:Start)=>{packet.graphSnapshot!.session.snapshot={...packet.graphSnapshot!.session.snapshot!,graphRevision:99};}],
    ["null candidate",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session,{candidates:[null]});}],
    ["sparse candidates",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session,{candidates:new Array(1)});}],
    ["null option",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.candidates[0]!,{options:[null]});}],
    ["bad candidate interface",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.candidates[0]!,{actualGeometryInterface:"unknown"});}],
    ["missing option reference",(packet:Start)=>{Reflect.deleteProperty(packet.graphSnapshot!.session.candidates[0]!.options[0]!,"reference");}],
    ["malformed browse candidate",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session,{browseCandidates:[null]});}],
    ["empty options",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.candidates[0]!,{options:[]});}],
    ["empty candidates with claimed reference",(packet:Start)=>{packet.graphSnapshot!.session.candidates=[];}],
    ["missing projected reference",(packet:Start)=>{packet.graphSnapshot!.result.candidateReferences=[];}],
    ["different claimed reference",(packet:Start)=>{packet.graphSnapshot!.result.candidateReferences=[{base:"P"}];}],
    ["different bound browse reference",(packet:Start)=>{packet.graphSnapshot!.session.browseCandidates=packet.graphSnapshot!.session.candidates;packet.graphSnapshot!.result.browseReferences=[{base:"P"}];}],
    ["wrong selection count",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.draft,{selectionCount:{}});}],
    ["malformed numeric option",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.candidates[0]!.options[0]!,{kind:"numericProperty",properties:["not-a-property"],subgeometry:null});}],
    ["missing point anchor",(packet:Start)=>{Object.assign(packet.graphSnapshot!.session.candidates[0]!.options[0]!,{kind:"point",point:null});}],
    ["divergent origin",(packet:Start)=>{packet.graphSnapshot!.session.snapshot={...packet.graphSnapshot!.session.snapshot!,origin:"pinned"};}],
    ["browse with bound proof",(packet:Start)=>{packet.mode="browse";}]
  ] as const)("refuses malformed current frame: %s",async (_label,mutate)=>{
    const {post,observe,pending}=rig(),packet=start();
    mutate(packet);
    await expect(observe(()=>post(packet))).rejects.toThrow();
    expect(post).toHaveBeenCalledExactlyOnceWith(packet);expect(pending.size).toBe(0);
  });

  it("rejects legacy Browse even when unidentifiable geometry is legitimately inventoried",async()=>{
    const {post,observe}=rig(),packet=start(1,"browse");
    if(!isLastGoodDslDocument(compiled)||!compiled.sourceLexicalNamespace)throw Error("Missing Browse fixture");
    const evaluation=evaluateElements(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex}));
    const candidates=referencePickCandidates({compiled:{...compiled,sourceLexicalNamespace:{...compiled.sourceLexicalNamespace,allDeclarations:[]}},evaluation,target:null});
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every(candidate=>candidate.options.length===0&&candidate.geometry&&candidate.authority?.status==="unidentifiable")).toBe(true);
    packet.graphSnapshot!.session.candidates=candidates;
    packet.graphSnapshot!.result.browseReferences=[];
    await expect(observe(()=>post(packet))).rejects.toThrow();
  });

  it.each(["missing geometry","different geometry identity","missing authority","wrong authority","missing reason","bound session","bound browse array"])(
    "rejects empty target rows or any obsolete Browse publication: %s",async mode=>{
      const {post,observe}=rig(),packet=start(1,mode.startsWith("bound")?"target-bound":"browse");
      const row={elementId:"A",actualGeometryInterface:"point" as const,options:[],
        geometry:{kind:"point" as const,elementId:"A",name:"A",x:0,y:0},
        authority:{status:"unidentifiable" as const,reason:"No unique canonical Source reference is proven"}};
      if(mode==="missing geometry")Reflect.deleteProperty(row,"geometry");
      if(mode==="different geometry identity")row.geometry.elementId="B";
      if(mode==="missing authority")Reflect.deleteProperty(row,"authority");
      if(mode==="wrong authority")Object.assign(row.authority,{status:"confirmed"});
      if(mode==="missing reason")row.authority.reason="";
      if(mode==="bound browse array")packet.graphSnapshot!.session.browseCandidates=[row];
      else packet.graphSnapshot!.session.candidates=[row];
      await expect(observe(()=>post(packet))).rejects.toThrow();
    });

  it("rejects Browse result claiming unavailable candidate and browse references",async()=>{
    const {post,observe}=rig(),first=start(1,"browse"),second=start(2,"browse");
    first.graphSnapshot!.result.candidateReferences=[{base:"A"}];
    second.graphSnapshot!.result.browseReferences=[{base:"P"}];
    await expect(observe(()=>post(first))).rejects.toThrow();
    await expect(observe(()=>post(second))).rejects.toThrow();
  });

  it("uses the producer identity key for numeric and textual occurrence spellings",async()=>{
    const {post,observe}=rig(),packet=start();
    Object.assign(packet.graphSnapshot!.session.candidates[0]!.options[0],{reference:{base:"A",occurrenceIndex:0}});
    packet.graphSnapshot!.result.candidateReferences=[{base:"A",occurrenceIndex:"0"}];
    expect(await observe(()=>post(packet))).toBe(packet);
  });

  it("accepts target-bound mode omission but rejects all legacy Browse starts",async()=>{
    const {post,observe}=rig(),browse=start(1,"browse"),legacy=start(2),localBrowse=start(3,"browse");
    delete legacy.mode;
    delete localBrowse.graphSnapshot;
    await expect(observe(()=>post(browse))).rejects.toThrow();
    expect(await observe(()=>post(legacy))).toBe(legacy);
    await expect(observe(()=>post(localBrowse),false)).rejects.toThrow();
  });

  it("supports local starts without a graph when the caller does not require one",async()=>{
    const {post,observe}=rig(),packet=start();
    delete packet.graphSnapshot;
    expect(await observe(()=>post(packet),false)).toBe(packet);
  });

  it("rejects if the Source changes after transport but before command completion",async()=>{
    const {post,observe,source}=rig(),command=deferred<void>();
    const observed=observe(()=>{post(start());return command.promise;});
    await tick();source.current=false;command.resolve();
    await expect(observed).rejects.toThrow("Source changed before Pick start publication completed");
  });

  it.each(["missing publication","pending command","pending transport"])(
    "cleanup terminates %s, restores original mocks, and retires late rejection safely",async mode=>{
      const {post,errors,observe,cleanup,pending}=rig(),command=deferred<void>(),transport=deferred<boolean>();
      if(mode==="pending transport")post.mockReturnValue(transport.promise);
      const originalPost=post.getMockImplementation(),originalError=errors.getMockImplementation();
      const observed=observe(()=>{
        if(mode!=="missing publication")post(start());
        return mode==="pending command"?command.promise:undefined;
      });
      await tick();expect(pending.size).toBe(1);
      cleanup();
      await expect(observed).rejects.toThrow("Registered fixture finished before Pick start publication and command completion");
      if(mode==="pending command")command.reject(Error("late command"));
      if(mode==="pending transport")transport.reject(Error("late transport"));
      await tick();expect(pending.size).toBe(0);
      expect(post.getMockImplementation()).toBe(originalPost);expect(errors.getMockImplementation()).toBe(originalError);
      // Late messages still reach the original transport, not the expired observer.
      if(mode==="pending transport")post.mockResolvedValue(true);
      await post(start(2));
      expect(post.mock.calls.at(-1)).toEqual([start(2)]);
    });

  it("rejects two new starts for one invocation instead of taking the first",async()=>{
    const {post,observe}=rig();
    await expect(observe(()=>{post(start(1));post(start(2));})).rejects.toThrow("Multiple new Pick start publications");
  });
});
