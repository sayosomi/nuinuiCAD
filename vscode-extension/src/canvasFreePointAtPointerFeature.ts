import * as vscode from "vscode";
import {
  isVscodeCanvasPointer,
  type VscodeCanvasPointer
} from "../../src/vscode/protocol";
import type { VscodeToExtensionMessage } from "../../src/vscode/protocol";
import {
  registerVscodeSourceAuthoringPositionFeature,
  type VscodeSourceAuthoringPosition,
  type VscodeSourceAuthoringPositionFeature
} from "./sourceAuthoringPositionFeature";
import { coordinatePointCreationPlacementFor, coordinatePointCreationPositionIsValid, sameCoordinatePointCreationSurface, type CoordinatePointCreationPlacement } from "./coordinatePointCreationPlacement";
import { canvasPresentationTextFor } from "./canvasPresentationLocalization";

export const VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID = "nuinuiCAD.createFreePointAtPointer";

export type { VscodeSourceAuthoringPosition } from "./sourceAuthoringPositionFeature";

export type VscodeCanvasFreePointAtPointerEndpoint = {
  sessionToken: object;
  document: vscode.TextDocument;
  isCurrent: () => boolean;
  isAuthoritativeReady: () => boolean;
  isCoordinatePointCreationActive?: () => boolean;
  lastCanvasPointer: () => VscodeCanvasPointer | null;
  postCoordinatePointCreationStart?: (documentVersion: number) => void;
  postCoordinatePointCreationAbort?: (modeRunId: number) => void;
  postFreePointAtPointer: (request: {
    requestId: number;
    documentVersion: number;
    pointer: VscodeCanvasPointer;
    sourcePosition: VscodeSourceAuthoringPosition;
  }) => void;
};

export type VscodeCanvasFreePointAtPointerFeature = vscode.Disposable & {
  handleAuthoritativeDocumentReady: (
    sessionToken: object,
    document: vscode.TextDocument,
    documentVersion: number
  ) => void;
  setExplicitSourceAuthoringPosition: (
    document: vscode.TextDocument,
    position: VscodeSourceAuthoringPosition
  ) => void;
  markCanvasEdit: (requestId: number, insertion?:{offset:number;insertedText:string}) => void;
  commitPlacement: (sessionToken:object, document:vscode.TextDocument, requestId:number, sourceOffset:number) => "visible"|"hidden"|null|undefined;
  handleSourceDocumentInvalidated: (document: vscode.TextDocument) => void;
  disposeSession: (sessionToken: object, document: vscode.TextDocument) => void;
  handleResult: (
    sessionToken: object,
    document: vscode.TextDocument,
    message: Extract<VscodeToExtensionMessage, { type: "canvasFreePointAtPointerResult" }>
  ) => void;
  handleCoordinatePointCreationClick: (
    endpoint: VscodeCanvasFreePointAtPointerEndpoint | null,
    documentVersion: number,
    pointer: VscodeCanvasPointer,
    modeRunId: number
  ) => void;
  cancelCoordinatePointCreationRun: (sessionToken: object, modeRunId: number) => void;
};

type PendingRequest = {
  sessionToken: object;
  document: vscode.TextDocument;
  documentUri: string;
  sourcePosition: VscodeSourceAuthoringPosition;
  expectedPostOffset?: number;
};

type DeferredInvocation = {
  endpoint: VscodeCanvasFreePointAtPointerEndpoint;
  document: vscode.TextDocument;
  documentUri: string;
  pointer: VscodeCanvasPointer;
  modeRunId: number;
};

type FreePointSessionState = {
  sessionToken: object;
  document: vscode.TextDocument;
  documentUri: string;
  queuedInvocations: DeferredInvocation[];
  inFlightRequestId: number | null;
  expectedDocumentVersion: number;
  provisionalCommandOwnedDocumentVersion: number | null;
  authoritativeReadyVersion: number | null;
  modeRunId: number;
  placement: CoordinatePointCreationPlacement;
  anchor: VscodeSourceAuthoringPosition;
  acceptedCount: number;
  endpoint: VscodeCanvasFreePointAtPointerEndpoint;
  cancelled: boolean;
};

export const isVscodeCanvasBlankContext = (context: unknown): boolean =>
  typeof context === "object" && context !== null &&
  (context as Record<string, unknown>).webviewSection === "blank";

const displayLanguage = (): string => {
  try {
    return vscode.env?.language ?? "en";
  } catch {
    return "en";
  }
};

const staleSourceAnchorError = (): string => canvasPresentationTextFor("canvas.staleSourceAnchor", displayLanguage());
const sourcePositionIsValid = (position: unknown): position is { line: number; character: number } => {
  if (typeof position !== "object" || position === null) return false;
  const candidate = position as { line?: unknown; character?: unknown };
  return typeof candidate.line === "number" && Number.isInteger(candidate.line) && candidate.line >= 0 &&
    typeof candidate.character === "number" && Number.isInteger(candidate.character) && candidate.character >= 0;
};

export const registerVscodeCanvasFreePointAtPointerFeature = ({
  activeCanvasEndpoint,
  sourceAuthoringPosition,
  createTypeScriptPoint
}: {
  activeCanvasEndpoint: (context?: unknown) => VscodeCanvasFreePointAtPointerEndpoint | null;
  sourceAuthoringPosition?: VscodeSourceAuthoringPositionFeature;
  createTypeScriptPoint?:()=>boolean;
}): VscodeCanvasFreePointAtPointerFeature => {
  const pendingRequests = new Map<number, PendingRequest>();
  const sessionStates = new Map<object, FreePointSessionState>();
  const retiredModeRuns = new WeakMap<object, number>();
  let handleSourceDocumentInvalidated: (document: vscode.TextDocument) => void = () => undefined;
  const ownedSourceAuthoringPosition = sourceAuthoringPosition ?? registerVscodeSourceAuthoringPositionFeature({
    onDocumentInvalidated: (document) => handleSourceDocumentInvalidated(document)
  });

  const livePlacement = (document:vscode.TextDocument) =>
    coordinatePointCreationPlacementFor(document,vscode.window.visibleTextEditors ?? []);
  const placementIsCurrent = (state:FreePointSessionState, checkInitialCaret:boolean):boolean=>{
    const current=livePlacement(state.document);
    return Boolean(current&&sameCoordinatePointCreationSurface(state.placement,current)&&
      (!checkInitialCaret||state.acceptedCount>0||
        (current.position.line===state.anchor.line&&current.position.character===state.anchor.character)));
  };

  const invalidateSessionState = (state: FreePointSessionState, errorMessage?: string): void => {
    state.queuedInvocations = [];
    if (state.inFlightRequestId !== null) {
      pendingRequests.delete(state.inFlightRequestId);
      ownedSourceAuthoringPosition.rejectCommandOwnedEdit(state.inFlightRequestId);
    }
    state.inFlightRequestId = null;
    state.provisionalCommandOwnedDocumentVersion = null;
    state.authoritativeReadyVersion = null;
    sessionStates.delete(state.sessionToken);
    if (errorMessage && !state.cancelled) {
      retiredModeRuns.set(state.sessionToken,state.modeRunId);
      state.endpoint.postCoordinatePointCreationAbort?.(state.modeRunId);
      void vscode.window.showErrorMessage(errorMessage);
    }
  };

  const stateForEndpoint = (endpoint: VscodeCanvasFreePointAtPointerEndpoint, modeRunId:number): FreePointSessionState | null => {
    const documentUri = endpoint.document.uri.toString();
    if(retiredModeRuns.get(endpoint.sessionToken)===modeRunId)return null;
    const existing=sessionStates.get(endpoint.sessionToken);
    if(existing&&(existing.document!==endpoint.document||existing.documentUri!==documentUri||existing.modeRunId!==modeRunId)){
      invalidateSessionState(existing,staleSourceAnchorError());
      if(existing.modeRunId===modeRunId)return null;
    }
    const current=sessionStates.get(endpoint.sessionToken);
    if(current)return current;
    const placement=livePlacement(endpoint.document);
    if(!placement){
      retiredModeRuns.set(endpoint.sessionToken,modeRunId);
      endpoint.postCoordinatePointCreationAbort?.(modeRunId);
      void vscode.window.showErrorMessage(staleSourceAnchorError());
      return null;
    }
    const created:FreePointSessionState={
      sessionToken:endpoint.sessionToken,document:endpoint.document,documentUri,queuedInvocations:[],
      inFlightRequestId:null,expectedDocumentVersion:endpoint.document.version,
      provisionalCommandOwnedDocumentVersion:null,authoritativeReadyVersion:null,
      modeRunId,placement,anchor:placement.position,acceptedCount:0,endpoint,cancelled:false
    };
    ownedSourceAuthoringPosition.setSourceAuthoringPosition(endpoint.document,placement.position);
    sessionStates.set(endpoint.sessionToken,created);
    return created;
  };

  const dispatchNext = (state: FreePointSessionState, allowEndpointReadiness: boolean): void => {
    if (state.inFlightRequestId !== null) return;
    const invocation = state.queuedInvocations[0];
    if (!invocation) return;
    const endpoint = invocation.endpoint;
    if (
      invocation.document !== state.document ||
      endpoint.sessionToken !== state.sessionToken ||
      endpoint.document !== state.document ||
      endpoint.document.uri.toString() !== state.documentUri ||
      !endpoint.isCurrent() || state.cancelled || !placementIsCurrent(state,true)
    ) {
      invalidateSessionState(state, staleSourceAnchorError());
      return;
    }
    if (endpoint.document.version !== state.expectedDocumentVersion) {
      invalidateSessionState(state, staleSourceAnchorError());
      return;
    }
    const readyForCurrentVersion = state.authoritativeReadyVersion === endpoint.document.version;
    if (!readyForCurrentVersion && (!allowEndpointReadiness || !endpoint.isAuthoritativeReady())) return;

    const sourcePosition=state.anchor;
    if(!coordinatePointCreationPositionIsValid(state.document,sourcePosition)){
      invalidateSessionState(state,staleSourceAnchorError());
      return;
    }
    const requestId = ownedSourceAuthoringPosition.beginCommandOwnedEdit({
      sessionToken: endpoint.sessionToken,
      document: endpoint.document,
      sourcePosition,
      onObserved: (documentVersion) => {
        const currentState = sessionStates.get(endpoint.sessionToken);
        if (currentState) currentState.provisionalCommandOwnedDocumentVersion = documentVersion;
      }
    });
    if (requestId === null) {
      invalidateSessionState(state, staleSourceAnchorError());
      return;
    }
    state.queuedInvocations = state.queuedInvocations.slice(1);
    state.inFlightRequestId = requestId;
    state.provisionalCommandOwnedDocumentVersion = null;
    state.authoritativeReadyVersion = null;
    pendingRequests.set(requestId, {
      sessionToken: endpoint.sessionToken,
      document: endpoint.document,
      documentUri: state.documentUri,
      sourcePosition
    });
    endpoint.postFreePointAtPointer({
      requestId,
      documentVersion: endpoint.document.version,
      pointer: invocation.pointer,
      sourcePosition
    });
  };

  const enqueuePointer = (
    endpoint: VscodeCanvasFreePointAtPointerEndpoint,
    pointer: VscodeCanvasPointer,
    modeRunId: number
  ): void => {
    if (!endpoint.isCurrent() || endpoint.isCoordinatePointCreationActive?.() === false) return;
    const documentUri = endpoint.document.uri.toString();
    const state = stateForEndpoint(endpoint,modeRunId);
    if(!state)return;
    if(state.cancelled||!placementIsCurrent(state,state.inFlightRequestId===null)){invalidateSessionState(state,staleSourceAnchorError());return;}
    if (
      (state.inFlightRequestId !== null || state.queuedInvocations.length > 0) &&
      (state.document !== endpoint.document ||
        (endpoint.document.version !== state.expectedDocumentVersion &&
          !(state.inFlightRequestId !== null &&
            state.provisionalCommandOwnedDocumentVersion === endpoint.document.version)))
    ) {
      invalidateSessionState(state, staleSourceAnchorError());
      return;
    }
    if(endpoint.document.version!==state.expectedDocumentVersion&&
      !(state.inFlightRequestId!==null&&state.provisionalCommandOwnedDocumentVersion===endpoint.document.version)){
      invalidateSessionState(state,staleSourceAnchorError());
      return;
    }

    const invocation: DeferredInvocation = {
      endpoint,
      document: endpoint.document,
      documentUri,
      pointer,
      modeRunId
    };
    state.queuedInvocations = [...state.queuedInvocations, invocation];
    dispatchNext(state, state.inFlightRequestId === null && state.queuedInvocations.length === 1);
  };

  const execute = (): void => {
    if(createTypeScriptPoint?.())return;
    const endpoint = activeCanvasEndpoint();
    if (!endpoint || !endpoint.isCurrent() || endpoint.isCoordinatePointCreationActive?.()) return;
    if (!endpoint.isAuthoritativeReady()) {
      void vscode.window.showErrorMessage(staleSourceAnchorError());
      return;
    }
    endpoint.postCoordinatePointCreationStart?.(endpoint.document.version);
  };

  const command = vscode.commands.registerCommand(
    VSCODE_CANVAS_FREE_POINT_AT_POINTER_COMMAND_ID,
    execute
  );

  handleSourceDocumentInvalidated = (document: vscode.TextDocument): void => {
    for (const state of [...sessionStates.values()]) {
      if (state.document === document) invalidateSessionState(state, staleSourceAnchorError());
    }
    for (const [requestId, pending] of pendingRequests) {
      if (pending.document === document) pendingRequests.delete(requestId);
    }
  };

  return Object.assign(vscode.Disposable.from(command, ...(sourceAuthoringPosition ? [] : [ownedSourceAuthoringPosition])), {
    handleAuthoritativeDocumentReady: (
      sessionToken: object,
      document: vscode.TextDocument,
      documentVersion: number
    ): void => {
      const state = sessionStates.get(sessionToken);
      if (!state || state.document !== document || state.documentUri !== document.uri.toString()) return;
      if (document.version !== documentVersion) return;
      state.authoritativeReadyVersion = documentVersion;
      dispatchNext(state, true);
    },
    setExplicitSourceAuthoringPosition: (
      document: vscode.TextDocument,
      position: VscodeSourceAuthoringPosition
    ): void => {
      ownedSourceAuthoringPosition.setExplicitSourceAuthoringPosition(document, position);
    },
    handleResult: (
      sessionToken: object,
      document: vscode.TextDocument,
      message: Extract<VscodeToExtensionMessage, { type: "canvasFreePointAtPointerResult" }>
    ): void => {
      const pending = pendingRequests.get(message.requestId);
      if (!pending || pending.sessionToken !== sessionToken || pending.document !== document) return;
      pendingRequests.delete(message.requestId);
      const state = sessionStates.get(pending.sessionToken);
      if (!state || state.document !== document || state.inFlightRequestId !== message.requestId) return;
      if (message.status === "rejected") {
        const rejectionReason = typeof message.rejectionReason === "string" && message.rejectionReason.trim().length > 0
          ? message.rejectionReason
          : staleSourceAnchorError();
        void vscode.window.showErrorMessage(rejectionReason);
        retiredModeRuns.set(state.sessionToken,state.modeRunId);
        state.endpoint.postCoordinatePointCreationAbort?.(state.modeRunId);
        invalidateSessionState(state);
        return;
      }
      state.inFlightRequestId = null;
      const provisionalDocumentVersion = state.provisionalCommandOwnedDocumentVersion;
      if (
        !sourcePositionIsValid(message.nextSourcePosition) ||
        document.version !== message.documentVersion ||
        message.documentVersion !== pending.sourcePosition.documentVersion + 1 ||
        provisionalDocumentVersion !== message.documentVersion ||
        !coordinatePointCreationPositionIsValid(document,{...message.nextSourcePosition,documentVersion:message.documentVersion}) ||
        (pending.expectedPostOffset!==undefined&&
          document.offsetAt(new vscode.Position(message.nextSourcePosition.line,message.nextSourcePosition.character))!==pending.expectedPostOffset)
      ) {
        invalidateSessionState(state, staleSourceAnchorError());
        return;
      }
      const completed = ownedSourceAuthoringPosition.completeCommandOwnedEdit({
        requestId: message.requestId,
        document,
        documentVersion: message.documentVersion,
        postPosition: message.nextSourcePosition
      });
      if (!completed) {
        invalidateSessionState(state, staleSourceAnchorError());
        return;
      }
      state.provisionalCommandOwnedDocumentVersion = null;
      state.expectedDocumentVersion = message.documentVersion;
      state.anchor={...message.nextSourcePosition,documentVersion:message.documentVersion};
      state.acceptedCount++;
      if(state.cancelled){sessionStates.delete(state.sessionToken);return;}
      if(!placementIsCurrent(state,false)){
        invalidateSessionState(state,staleSourceAnchorError());return;
      }
      if (state.queuedInvocations.length === 0) return;
      if (state.authoritativeReadyVersion === message.documentVersion) dispatchNext(state, false);
    },
    commitPlacement: (sessionToken:object,document:vscode.TextDocument,requestId:number,sourceOffset:number) => {
      const pending=pendingRequests.get(requestId);
      if(!pending)return undefined;
      const state=sessionStates.get(sessionToken);
      if(!state||state.cancelled||pending.document!==document||pending.sessionToken!==sessionToken||
        state.inFlightRequestId!==requestId||state.document!==document||
        document.version!==pending.sourcePosition.documentVersion||!placementIsCurrent(state,true)||
        !coordinatePointCreationPositionIsValid(document,pending.sourcePosition)||
        document.offsetAt(new vscode.Position(pending.sourcePosition.line,pending.sourcePosition.character))!==sourceOffset)return null;
      return state.placement.kind;
    },
    markCanvasEdit: (requestId: number,insertion?:{offset:number;insertedText:string}): void => {
      const pending=pendingRequests.get(requestId);
      if(pending&&insertion){
        // The serializer has no trailing newline. Any trailing separator is
        // outside the new declaration and must not become the next anchor.
        const trailing=insertion.insertedText.match(/(?:\r\n|\r|\n)$/)?.[0].length??0;
        pending.expectedPostOffset=insertion.offset+insertion.insertedText.length-trailing;
      }
      ownedSourceAuthoringPosition.markCommandOwnedEdit(requestId);
    },
    handleSourceDocumentInvalidated,
    handleCoordinatePointCreationClick: (
      endpoint: VscodeCanvasFreePointAtPointerEndpoint | null,
      documentVersion: number,
      pointer: VscodeCanvasPointer,
      modeRunId: number
    ): void => {
      const currentEndpoint = endpoint ?? activeCanvasEndpoint();
      if (
        !currentEndpoint ||
        !currentEndpoint.isCurrent() ||
        currentEndpoint.isCoordinatePointCreationActive?.() === false ||
        !Number.isInteger(documentVersion) ||
        !isVscodeCanvasPointer(pointer) ||
        !Number.isInteger(modeRunId)
      ) return;
      if(currentEndpoint.document.version!==documentVersion){
        const state=sessionStates.get(currentEndpoint.sessionToken);
        const ownPriorVersion=state?.modeRunId===modeRunId&&state.document===currentEndpoint.document&&
          state.inFlightRequestId!==null&&!state.cancelled&&state.expectedDocumentVersion===documentVersion&&
          state.provisionalCommandOwnedDocumentVersion===currentEndpoint.document.version&&
          documentVersion+1===currentEndpoint.document.version;
        if(!ownPriorVersion){
          if(state?.modeRunId===modeRunId)invalidateSessionState(state,staleSourceAnchorError());
          else{
            retiredModeRuns.set(currentEndpoint.sessionToken,modeRunId);
            currentEndpoint.postCoordinatePointCreationAbort?.(modeRunId);
            void vscode.window.showErrorMessage(staleSourceAnchorError());
          }
          return;
        }
      }
      enqueuePointer(currentEndpoint, pointer, modeRunId);
    },
    cancelCoordinatePointCreationRun: (sessionToken: object, modeRunId: number): void => {
      retiredModeRuns.set(sessionToken,modeRunId);
      const state = sessionStates.get(sessionToken);
      if (!state||state.modeRunId!==modeRunId) return;
      state.cancelled=true;
      state.queuedInvocations = state.queuedInvocations.filter((invocation) => invocation.modeRunId !== modeRunId);
      if (state.inFlightRequestId === null && state.queuedInvocations.length === 0) {
        sessionStates.delete(sessionToken);
      }
    },
    disposeSession: (sessionToken: object, document: vscode.TextDocument): void => {
      const state = sessionStates.get(sessionToken);
      if (state?.document === document) invalidateSessionState(state);
      for (const [requestId, pending] of pendingRequests) {
        if (pending.sessionToken === sessionToken && pending.document === document) pendingRequests.delete(requestId);
      }
    }
  }
  ) as VscodeCanvasFreePointAtPointerFeature;
};
