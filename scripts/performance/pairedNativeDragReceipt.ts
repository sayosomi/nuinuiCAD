import { sameNumericCanvasScope } from '../../src/vscode/typeScriptCanvasActivation';
import assert from "node:assert/strict";
import type { BrowserPairedDragSnapshot,BrowserPairedDragPaint,BrowserPairedDragInteraction } from "../../src/performance/pairedDragBrowserObserver";
import type { PairedNativeDragHostRequest,PairedNativeDragHostInteractionStatus } from "../../vscode-extension/src/pairedNativeDragHostObservation";
import {verifyPairedDragRows,type DragFrame,type DragSourceReceipt} from "./pairedNativeDragProtocol";
import type {PairedNamedGeometry} from "../../src/performance/pairedCanvasGeometryContract";
import type {BenchmarkRenderSurface} from "../../src/performance/benchmarkResultSchema";

export type DragHostChange={version:number;text:string;sourceWrittenAt:number;reason?:number;changes:readonly {rangeOffset:number;rangeLength:number;text:string}[]};
export type DragHostUndo={requestReceivedAt:number;beforeVersion:number;commandReturnedAt:number};
export type DragHostAliasChange={documentUri:string;version:number;text:string;sourceWrittenAt:number};
export type DragHostPhysicalDocument={documentUri:string;version:number;text:string;dirty:boolean};
export type DragHostSnapshot={hostPid:number;documentUri:string;version:number;text:string;dirty:boolean;physicalRootDocuments:readonly DragHostPhysicalDocument[];aliasChanges:readonly DragHostAliasChange[];changes:readonly DragHostChange[];undos:readonly DragHostUndo[];requests:readonly PairedNativeDragHostRequest[]};
export const browserPaintFrame=(paint:BrowserPairedDragPaint):DragFrame=>({...paint,geometry:paint.geometry.rows});

/** Join by exact real operation id + document version. Each clock stays in
 * its own process; the Webview notification must be independently retained. */
export function pairedDragSourceReceipts(side:"legacy"|"typescript",before:DragHostSnapshot,after:DragHostSnapshot,reset:DragHostSnapshot,browser:BrowserPairedDragSnapshot,hash:(root:string)=>string):{source:DragSourceReceipt;reset:DragSourceReceipt;writesBeforeRelease:number}{
  for(const snapshot of [before,after,reset]){assert.equal(snapshot.aliasChanges.length,0,"same physical Source alias changed");assert.deepEqual(snapshot.physicalRootDocuments,[{documentUri:snapshot.documentUri,version:snapshot.version,text:snapshot.text,dirty:snapshot.dirty}],"one exact native root buffer required");}
  assert.equal(before.hostPid,after.hostPid);assert.equal(before.hostPid,reset.hostPid);assert.equal(before.documentUri,after.documentUri);assert.equal(before.documentUri,reset.documentUri);
  assert.equal(after.version,before.version+1);assert.equal(reset.version,after.version+1);assert.equal(reset.text,before.text);
  assert.equal(after.changes.length,before.changes.length+1);assert.equal(reset.changes.length,after.changes.length+1);
  assert.deepEqual(after.changes.slice(0,before.changes.length),before.changes);assert.deepEqual(reset.changes.slice(0,after.changes.length),after.changes);
  const write=after.changes.at(-1)!,undoWrite=reset.changes.at(-1)!;
  assert.equal(write.version,after.version);assert.equal(write.text,after.text);assert.equal(undoWrite.version,reset.version);assert.equal(undoWrite.text,reset.text);
  assert.equal(undoWrite.reason,1,"native VS Code Undo document event");
  assert(!browser.cancellations.some(c=>c.notify),"native gesture was cancelled");
  assert.equal(browser.releases.length,1);const release=browser.releases[0]!;
  assert.equal(release.sourceVersion,before.version);assert.equal(release.producer,browser.admission?.producer);assert(browser.admission?.ordinary);
  const up=browser.pointers.at(-1);assert(up?.type==="pointerup"&&release.at>=up.at);
  assert.equal(after.requests.length,before.requests.length+1);assert.deepEqual(after.requests.slice(0,before.requests.length),before.requests);assert.deepEqual(reset.requests,after.requests);
  const request=after.requests.at(-1)!;assert.equal(request.side,side);assert.equal(request.documentUri,before.documentUri);assert.equal(request.version,before.version);assert.equal(request.operationId,release.operationId);
  assert.equal(after.undos.length,before.undos.length);assert.equal(reset.undos.length,after.undos.length+1);assert.deepEqual(reset.undos.slice(0,after.undos.length),after.undos);
  const undo=reset.undos.at(-1)!;assert.equal(undo.beforeVersion,after.version);assert(undo.commandReturnedAt>=undo.requestReceivedAt);
  assert(browser.source.every(s=>s.version>=before.version&&(s.version!==before.version||s.text===before.text)));
  const sourceEvents=browser.source.filter(s=>s.version>before.version);
  const releaseEvents=sourceEvents.filter(s=>s.version===after.version),undoEvents=sourceEvents.filter(s=>s.version===reset.version);
  // Identical same-version IPC notifications may be repeated. Preserve every
  // raw message, verify all exact content, and use first actual receipt time.
  assert(releaseEvents.length&&undoEvents.length);assert.equal(sourceEvents.length,releaseEvents.length+undoEvents.length);
  assert(releaseEvents.every(s=>s.text===after.text)&&undoEvents.every(s=>s.text===reset.text));
  assert(releaseEvents[0]!.receivedAt<=undoEvents[0]!.receivedAt);
  const receipt=(operation:DragSourceReceipt["operation"],prior:DragHostSnapshot,current:DragHostSnapshot,event:DragHostChange,requestReceivedAt:number,webviewReceivedAt:number):DragSourceReceipt=>({
    gesture:browser.gesture,operation,beforeVersion:prior.version,afterVersion:current.version,writes:1,beforeRootText:prior.text,afterRootText:current.text,beforeSourceSha256:hash(prior.text),afterSourceSha256:hash(current.text),webviewReceivedAt,
    host:{clock:"extension-host",sourceWrittenAt:event.sourceWrittenAt,requestReceivedAt}
  });
  return {source:receipt("native-release",before,after,write,request.requestReceivedAt,releaseEvents[0]!.receivedAt),reset:receipt("native-undo",after,reset,undoWrite,undo.requestReceivedAt,undoEvents[0]!.receivedAt),writesBeforeRelease:after.changes.slice(before.changes.length).filter(change=>change.sourceWrittenAt<request.requestReceivedAt).length};
}

/** Every observed current formal repaint for this exact new Source version
 * must agree with the independent oracle. The earliest accepted rAF is the
 * response, not whichever duplicate repaint was newest when queried. */
export function firstCurrentFormalDragFrame(browser:BrowserPairedDragSnapshot,version:number,expected:readonly PairedNamedGeometry[],surface:BenchmarkRenderSurface):BrowserPairedDragPaint{
  const paints=browser.paints.filter(p=>p.kind==="formal"&&p.sourceVersion===version);assert(paints.length,"actual formal paint receipt");
  let last=-Infinity;const ids=new Set<string>();
  for(const paint of paints){
    assert(paint.current&&paint.gesture===browser.gesture&&paint.producer===browser.admission?.producer&&Number.isFinite(paint.at)&&paint.at>=last&&!ids.has(paint.paintId));
    assert.deepEqual(paint.surface,surface);assert(verifyPairedDragRows(paint.geometry.rows,expected),"every current formal repaint must match independent geometry");
    last=paint.at;ids.add(paint.paintId);
  }
  return paints[0]!;
}

/** Setup-only native activation proof. The existing Host/renderer epoch
 * guards are not bypassed; source and actual document identity stay exact. */
export function pairedNativeDragInteractionReady(host:PairedNativeDragHostInteractionStatus|undefined,browser:BrowserPairedDragInteraction|undefined,before:Pick<DragHostSnapshot,"documentUri"|"version">):boolean{
  return !!host&&!!browser&&host.documentUri===before.documentUri&&host.documentVersion===before.version&&host.focused&&host.visible&&host.active&&host.numericActive&&host.ordinaryCurrent&&!host.pendingNativeEdit&&browser.enabled&&browser.active&&!browser.awaitingOwner&&browser.epoch===host.numericEpoch&&browser.generation===host.generation&&
    host.scope?.revision===before.version&&host.scope.generation===host.generation&&sameNumericCanvasScope(browser.scope,host.scope);
}
