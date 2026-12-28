import { nativeShowQuickPick } from "./nativeQuickInput";
import type {TemporaryExtractGraphEvidence} from "../../src/vscode/referencePickExtractProjectionProof";
import type { TerminalGeometryHoleParserEvidence } from "../../src/vscode/referencePickTerminalGeometryHole";
import * as vscode from "vscode";
import { canonicalVscodeDocumentId } from "./multiDocumentHost";
import { pureConstructionPickTargetRequiresReceipt, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import {
  isCanonicalReferencePickReference,
  isValidNumericReferencePickCandidate,
  referencePickReferenceKey,
  referencePickTargetProofFor,
  sameReferencePickTargetProof,
  type VscodeReferencePickTargetProof,
  type VscodeReferencePickSnapshotProvenance,
  type VscodeReferencePickCancelRequest,
  type VscodeReferencePickNumericCandidate,
  type VscodeReferencePickNumericPropertyDraft,
  type VscodeReferencePickResult,
  type VscodeReferencePickStartRequest,
  type VscodeReferencePickStartedResult
} from "../../src/vscode/referencePickProtocol";
import { planVscodeReferencePickSourceEdit } from "../../src/vscode/referencePickSourceEdit";
import type { CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import {
  currentCompiledSemanticSnapshotFor,
  type NuiLanguageAnalysisSession
} from "./languageAnalysisSession";
import {
  normalizedSourceFor,
  rawOffsetFromNormalized,
  vscodeRangeForNormalized
} from "./sourceOffsetAdapter";

export type VscodeReferencePickSourceBridgeResult =
  | "active"
  | "started"
  | "applied"
  | "canceled"
  | "stale"
  | "rejected"
  | "ignored";

export type VscodeReferencePickRefusal =
  | "candidate-or-target" | "source-changed" | "graph-changed" | "runtime-unproved" | "source-write-failed";

export type VscodeReferencePickAppliedHandoff = {
  documentUri: string;
  documentVersion: number;
  preConfirmSource: string;
  postConfirmSource: string;
  normalizedSourceOffset: number;
  targetProof: VscodeReferencePickTargetProof;
  references: readonly CanonicalGeometrySourceReference[];
  numericProperty?: VscodeReferencePickNumericPropertyDraft;
};

export type VscodeReferencePickSourceBridge = {
  start: () => VscodeReferencePickStartRequest | null;
  handleResult: (result: VscodeReferencePickResult) => Promise<VscodeReferencePickSourceBridgeResult>;
  cancel: () => void;
  dispose: () => void;
  activeRequest: () => VscodeReferencePickStartRequest | null;
  isApplying: () => boolean;
  appliedHandoff: () => VscodeReferencePickAppliedHandoff | null;
  refusal?: () => VscodeReferencePickRefusal | null;
};

type BridgePhase = "waiting" | "active" | "confirming" | "applying" | "finished";

type BridgeState = {
  request: VscodeReferencePickStartRequest;
  phase: BridgePhase;
  allowedCandidateReferences: readonly CanonicalGeometrySourceReference[] | null;
  retainedImmutableReferences: readonly CanonicalGeometrySourceReference[];
  orderedOccurrences?: {min:number;max?:number};
  allowedNumericCandidates: readonly VscodeReferencePickNumericCandidate[] | null;
  snapshot?: VscodeReferencePickSnapshotProvenance;
};

/** Escapes text before it is passed as literal data to the snippet engine. */
export const snippetLiteralForText = (text: string): string =>
  text.replace(/[\\$}]/g, (character) => `\\${character}`);

const sameDocumentUri = (document: vscode.TextDocument, documentUri: string): boolean =>
  document.uri.toString() === documentUri;

const isOpenDocument = (document: vscode.TextDocument): boolean =>
  vscode.workspace.textDocuments.some((candidate) => candidate === document || candidate.uri.toString() === document.uri.toString());

export const createVscodeReferencePickSourceBridge = ({
  editor,
  languageAnalysisSession,
  requestId,
  normalizedSourceOffset,
  initialDraftReferences,
  initialNumericPropertyDraft,
  preserveSourceFocus,
  expectedTargetProof,
  browse = false,
  semanticSnapshot,
  validateSemanticSnapshot,
  preserveUnchangedSource,
  validateGraphDraftEdit,
  verifiedRetainedReferencesForStart,
  verifiedOrderedOccurrencesForStart,
  terminalGraphRoot,
  temporaryExtractRecovery,
  postMessage
}: {
  editor: vscode.TextEditor;
  languageAnalysisSession: NuiLanguageAnalysisSession;
  requestId: number;
  normalizedSourceOffset: number;
  initialDraftReferences?: readonly CanonicalGeometrySourceReference[];
  initialNumericPropertyDraft?: VscodeReferencePickNumericPropertyDraft;
  preserveSourceFocus?: true;
  expectedTargetProof?: VscodeReferencePickTargetProof;
  browse?: boolean;
  stagedAuthoredGeometry?: true;
  semanticSnapshot?: import("./multiDocumentHost").VscodeMultiDocumentLanguageSemanticSnapshot;
  validateSemanticSnapshot?: () => Promise<boolean>;
  /** Completed saved-graph target must not create a native no-op transaction. */
  preserveUnchangedSource?: true;
  validateGraphDraftEdit?: (plan: { range: { from: number; to: number }; replacement: string }) => Promise<boolean|{isCurrent:()=>boolean}>;
  verifiedRetainedReferencesForStart?:()=>readonly CanonicalGeometrySourceReference[]|undefined;
  verifiedOrderedOccurrencesForStart?:()=>VscodeReferencePickStartedResult["orderedOccurrences"];
  terminalGraphRoot?: TerminalGeometryHoleParserEvidence;
  temporaryExtractRecovery?:{candidate:import("@nuinuicad/nui-language").CompiledDslDocument;evidence:TemporaryExtractGraphEvidence};
  postMessage: (message: VscodeReferencePickStartRequest | VscodeReferencePickCancelRequest) => unknown;
}): VscodeReferencePickSourceBridge => {
  const document = editor.document;
  const documentUri = document.uri.toString();
  let state: BridgeState | null = null;
  let changeDisposable: vscode.Disposable | null = null;
  let closeDisposable: vscode.Disposable | null = null;
  let appliedHandoff: VscodeReferencePickAppliedHandoff | null = null;
  let refusal:VscodeReferencePickRefusal|null=null;

  const disposeListeners = (): void => {
    changeDisposable?.dispose();
    closeDisposable?.dispose();
    changeDisposable = null;
    closeDisposable = null;
  };

  const finish = (): void => {
    if (state) state.phase = "finished";
    disposeListeners();
  };

  const cancel = (): void => {
    const current = state;
    if (!current || current.phase === "finished") return;
    current.phase = "finished";
    postMessage({
      type: "referencePickCancelRequest",
      requestId: current.request.requestId,
      documentUri: current.request.documentUri,
      documentVersion: current.request.documentVersion
    });
    disposeListeners();
  };

  const registerFreshnessListeners = (): void => {
    changeDisposable = vscode.workspace.onDidChangeTextDocument((event) => {
      if (
        state?.phase === "applying" ||
        event.contentChanges.length === 0 ||
        !sameDocumentUri(event.document, documentUri)
      ) return;
      refusal="source-changed";cancel();
    });
    closeDisposable = vscode.workspace.onDidCloseTextDocument((closed) => {
      if (sameDocumentUri(closed, documentUri)) {refusal="source-changed";cancel();}
    });
  };

  const start = (): VscodeReferencePickStartRequest | null => {
    if (browse || state && state.phase !== "finished") return null;
    if (semanticSnapshot && (
      !validateSemanticSnapshot ||
      semanticSnapshot.sourceDocumentUri !== documentUri ||
      semanticSnapshot.rootDocumentId !== String(canonicalVscodeDocumentId(document.uri))
    )) return null;
    if (!isOpenDocument(document) || !Number.isInteger(normalizedSourceOffset) || !documentUri.startsWith("file:") || !document.fileName.endsWith(".nui")) return null;
    const rawSource = document.getText();
    if (languageAnalysisSession.getSource() !== rawSource) languageAnalysisSession.replaceSource(rawSource);
    const source = {
      normalizedSource: normalizedSourceFor(rawSource),
      sourceRevision: languageAnalysisSession.getSourceRevision()
    };
    const semantic = semanticSnapshot && semanticSnapshot.documentVersion === document.version && semanticSnapshot.sourceText === source.normalizedSource
      ? semanticSnapshot : semanticSnapshot ? null : currentCompiledSemanticSnapshotFor(languageAnalysisSession, source);
    if (semanticSnapshot) source.sourceRevision = semanticSnapshot.sourceRevision;
    const target = semantic?.compiled ? queryDslReferencePickTarget({ source, position: normalizedSourceOffset, semantic }) : null;
    if(target&&semantic?.compiled&&pureConstructionPickTargetRequiresReceipt(semantic.compiled,target)&&!validateGraphDraftEdit)return null;
    const targetProof = target ? referencePickTargetProofFor(source.normalizedSource, target) : null;
    if (!targetProof || (expectedTargetProof && !sameReferencePickTargetProof(targetProof, expectedTargetProof))) return null;

    const request: VscodeReferencePickStartRequest = {
      type: "referencePickStartRequest",
      requestId,
      documentUri,
      documentVersion: document.version,
      normalizedSourceOffset,
      mode: "target-bound",
      targetProof,
      ...(initialDraftReferences !== undefined ? { initialDraftReferences: [...initialDraftReferences] } : {}),
      ...(initialNumericPropertyDraft ? { initialNumericPropertyDraft } : {}),
      ...(preserveSourceFocus ? { preserveSourceFocus: true } : {})
    };
    refusal=null;
    state = {
      request,
      phase: "waiting",
      allowedCandidateReferences: null,
      retainedImmutableReferences: [],
      allowedNumericCandidates: null
    };
    registerFreshnessListeners();
    postMessage(request);
    return request;
  };

  const resultBelongsToCurrentRequest = (result: VscodeReferencePickResult): boolean => {
    const current = state?.request;
    return !!current &&
      result.requestId === current.requestId &&
      result.documentUri === current.documentUri &&
      result.documentVersion === current.documentVersion &&
      sameReferencePickTargetProof(result.targetProof, current.targetProof);
  };

  const handleResult = async (
    result: VscodeReferencePickResult
  ): Promise<VscodeReferencePickSourceBridgeResult> => {
    const current = state;
    if (!current || current.phase === "finished") return "ignored";
    if (!resultBelongsToCurrentRequest(result)) {
      if (result.requestId === current.request.requestId) cancel();
      return "ignored";
    }

    if (result.status === "started") {
      if (
        current.phase !== "waiting" || result.sessionMode === "browse" || result.browseReferences !== undefined ||
        result.browseNumericCandidates !== undefined || result.snapshot?.origin === "independent-prefix" ||
        !result.candidateReferences.every(isCanonicalReferencePickReference) ||
        (current.request.targetProof?.role === "numericPropertyBase" && (
          result.numericCandidates === undefined ||
          !result.numericCandidates.every(isValidNumericReferencePickCandidate) ||
          result.numericCandidates.some((candidate) => !result.candidateReferences.some((reference) =>
            referencePickReferenceKey(reference) === referencePickReferenceKey(candidate.reference)
          ))
        ))
      ) {
        cancel();
        return "rejected";
      }
      const retained=result.retainedImmutableReferences??[];
      // Only the Host-built exact graph response may authorize an existing
      // non-drawable entry. A webview cannot invent a retained reference.
      const verifiedRetained=verifiedRetainedReferencesForStart?.()??[];
      if(retained.length&&(!validateGraphDraftEdit||current.request.targetProof?.multiplicity!=="multiple"||
        !retained.every(isCanonicalReferencePickReference)||JSON.stringify(retained)!==JSON.stringify(verifiedRetained))){
        cancel();return "rejected";
      }
      const ordered=verifiedOrderedOccurrencesForStart?.();
      if(JSON.stringify(result.orderedOccurrences)!==JSON.stringify(ordered)||ordered&&
        (!validateGraphDraftEdit||current.request.targetProof?.multiplicity!=="multiple")){
        cancel();return "rejected";
      }
      current.orderedOccurrences=ordered;
      current.retainedImmutableReferences=retained;
      current.snapshot = result.snapshot;
      current.phase = "active";
      current.allowedCandidateReferences = [...result.candidateReferences];
      current.allowedNumericCandidates = result.numericCandidates ? [...result.numericCandidates] : null;
      return "started";
    }

    // Legacy Pick messages never carry the authority for a clipboard action
    // or a new arbitrary edit range. Cancel the outdated overlay so the Host
    // cannot retire its listener while the old Webview still owns Pick focus.
    if (result.status === "copy" || result.status === "explicit-edit") { cancel(); return "rejected"; }

    if (result.status === "canceled" || result.status === "stale" || result.status === "rejected") {
      finish();
      return result.status;
    }
    if (result.status !== "confirmed") return "ignored";
    // Claim before any await. A second confirmation cannot retire or write
    // the first, and cancellation during graph verification cannot re-enter.
    if(current.phase==="confirming"||current.phase==="applying")return "ignored";
    const reject=(reason:VscodeReferencePickRefusal,outcome:"rejected"|"stale"="rejected")=>{
      refusal=reason;cancel();return outcome;
    };
    if (
      current.phase !== "active" ||
      !current.allowedCandidateReferences ||
      (current.request.targetProof?.role === "numericPropertyBase" && !current.allowedNumericCandidates)
    ) {
      return reject("candidate-or-target");
    }
    if(JSON.stringify(current.snapshot)!==JSON.stringify(result.snapshot))return reject("candidate-or-target");
    if (!isOpenDocument(document) || document.version !== current.request.documentVersion) return reject("source-changed","stale");
    current.phase="confirming";
    const rawSource = document.getText();
    const live=()=>state===current&&current.phase==="confirming";
    const interrupted=()=>refusal==="source-changed"?"stale" as const:"canceled" as const;
    const fresh=()=>isOpenDocument(document)&&document.version===current.request.documentVersion&&document.getText()===rawSource;
    if(validateSemanticSnapshot){
      const valid=await validateSemanticSnapshot().catch(()=>false);
      if(!live())return interrupted();
      if(!fresh())return reject("source-changed","stale");
      if(!valid)return reject("graph-changed","stale");
    }
    if(!live())return interrupted();
    if(!fresh())return reject("source-changed","stale");
    if (languageAnalysisSession.getSource() !== rawSource) languageAnalysisSession.replaceSource(rawSource);
    const source = {
      normalizedSource: normalizedSourceFor(rawSource),
      sourceRevision: languageAnalysisSession.getSourceRevision()
    };
    const semantic = semanticSnapshot && semanticSnapshot.documentVersion === document.version && semanticSnapshot.sourceText === source.normalizedSource
      ? semanticSnapshot : semanticSnapshot ? null : currentCompiledSemanticSnapshotFor(languageAnalysisSession, source);
    if (semanticSnapshot) source.sourceRevision = semanticSnapshot.sourceRevision;
    if (!semantic?.compiled) {
      return reject("graph-changed","stale");
    }
    if (!current.request.targetProof) return reject("candidate-or-target");
    const numericProperty = result.resultKind === "numericProperty"
      ? { reference: result.reference, property: result.property }
      : undefined;
    const plan = planVscodeReferencePickSourceEdit({
      source,
      compiled: semantic.compiled,
      normalizedSourceOffset: current.request.normalizedSourceOffset,
      targetProof: current.request.targetProof,
      references: result.resultKind === "geometry" ? result.references : [],
      ...(result.resultKind==="geometry"&&result.occurrences!==undefined?{occurrences:result.occurrences}:{}),
      allowedCandidateReferences: current.allowedCandidateReferences,
      retainedImmutableReferences: current.retainedImmutableReferences,
      ...(validateGraphDraftEdit ? { requiresGraphDraftValidation: true } : {}),
      ...(terminalGraphRoot ? { terminalGraphRoot } : {}),
      ...(temporaryExtractRecovery?{temporaryExtractRecovery}:{}),
      ...(numericProperty ? { numericProperty } : {}),
      ...(current.allowedNumericCandidates ? { allowedNumericCandidates: current.allowedNumericCandidates } : {})
    });
    if (!plan) {
      return reject("candidate-or-target");
    }

    if (plan.sewingChoices) {
      const selected = await nativeShowQuickPick(plan.sewingChoices);
      if (!live()) return interrupted();
      if (!fresh()) return reject("source-changed", "stale");
      if (!selected) { finish(); return "canceled"; }
      if (!plan.sewingChoices.includes(selected)) return reject("candidate-or-target");
      plan.replacement = selected;
    }
    if (preserveUnchangedSource && source.normalizedSource.slice(plan.range.from, plan.range.to) === plan.replacement) {
      finish();
      return "canceled";
    }

    let nativeFence:(()=>boolean)|undefined;
    if(validateGraphDraftEdit){
      const valid=await validateGraphDraftEdit(plan).catch(()=>false);
      if(!live())return interrupted();
      if(!fresh())return reject("source-changed","stale");
      if(!valid){
        if(validateSemanticSnapshot){
          const currentGraph=await validateSemanticSnapshot().catch(()=>false);
          if(!live())return interrupted();
          if(!fresh())return reject("source-changed","stale");
          if(!currentGraph)return reject("graph-changed","stale");
        }
        return reject("runtime-unproved");
      }
      if(typeof valid==="object")nativeFence=valid.isCurrent;
    }
    if(!live())return interrupted();
    if(!fresh())return reject("source-changed","stale");

    current.phase = "applying";
    const preConfirmSource = rawSource;
    const editRange = vscodeRangeForNormalized(document, rawSource, plan.range);
    const rawRangeStart = rawOffsetFromNormalized(rawSource, plan.range.from);
    const rawRangeEnd = rawOffsetFromNormalized(rawSource, plan.range.to);
    const rawReplacement = plan.preserveWhitespace && document.eol === vscode.EndOfLine.CRLF
      ? plan.replacement.replace(/\n/g, "\r\n")
      : plan.replacement;
    const expectedPostConfirmSource = rawSource.slice(0, rawRangeStart) +
      rawReplacement +
      rawSource.slice(rawRangeEnd);
    let shownEditor: vscode.TextEditor;
    try {
      shownEditor = await vscode.window.showTextDocument(document, {
        viewColumn: editor.viewColumn,
        preserveFocus: false,
        preview: false,
        selection: editRange
      });
      if (state !== current || current.phase !== "applying") return "canceled";
      if(validateSemanticSnapshot){
        const valid=await validateSemanticSnapshot().catch(()=>false);
        if(state!==current||current.phase!=="applying")return interrupted();
        if(!fresh())return reject("source-changed","stale");
        if(!valid)return reject("graph-changed","stale");
      }
      if (state !== current || current.phase !== "applying") return "canceled";
      if (!sameDocumentUri(shownEditor.document, documentUri) || document.version !== current.request.documentVersion || document.getText() !== preConfirmSource || vscode.window.activeTextEditor !== shownEditor) {
        return reject("source-changed","stale");
      }
      if(nativeFence&&!nativeFence())return reject("runtime-unproved");
      // Snippet insertion can reindent multiline text. A proven array edit is
      // literal and atomic, including the no-op confirmation case.
      const commandResult = expectedPostConfirmSource === preConfirmSource || (plan.preserveWhitespace
        ? await shownEditor.edit(
            builder => builder.replace(editRange, rawReplacement),
            { undoStopBefore: true, undoStopAfter: true }
          )
        : await vscode.commands.executeCommand<unknown>(
            "editor.action.insertSnippet",
            { snippet: snippetLiteralForText(plan.replacement), ranges: [editRange] }
          ));
      if (commandResult === false || document.getText() !== expectedPostConfirmSource) {
        refusal="source-write-failed";finish();
        return "rejected";
      }
    } catch {
      refusal="source-write-failed";finish();
      return "rejected";
    }

    appliedHandoff = {
      documentUri,
      documentVersion: document.version,
      preConfirmSource,
      postConfirmSource: document.getText(),
      normalizedSourceOffset: current.request.normalizedSourceOffset,
      targetProof: current.request.targetProof,
      references: result.resultKind === "geometry" ? [...result.references] : [],
      ...(numericProperty ? { numericProperty } : {})
    };

    const rawCaretOffset = plan.preserveWhitespace
      ? rawRangeStart + rawReplacement.length
      : rawRangeStart + plan.caretNormalizedOffset - plan.range.from;
    const caret = document.positionAt(rawCaretOffset);
    finish();
    try {
      await vscode.window.showTextDocument(document, {
        viewColumn: editor.viewColumn,
        preserveFocus: false,
        preview: false,
        selection: new vscode.Range(caret, caret)
      });
    } catch {
      // The canonical edit already succeeded. Focus restoration is best effort
      // if the editor disappears concurrently after the applied mutation.
    }
    return "applied";
  };

  return {
    start,
    handleResult,
    cancel,
    dispose: finish,
    activeRequest: () => state && state.phase !== "finished" ? state.request : null,
    isApplying: () => state?.phase === "applying",
    refusal:()=>refusal,
    appliedHandoff: () => appliedHandoff
  };
};
