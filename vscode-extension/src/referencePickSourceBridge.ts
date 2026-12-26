import type { TerminalGeometryHoleParserEvidence } from "../../src/vscode/referencePickTerminalGeometryHole";
import * as vscode from "vscode";
import { writeCanonicalReferenceToClipboard } from "./referenceClipboard";
import { canonicalVscodeDocumentId } from "./multiDocumentHost";
import { pureConstructionPickTargetRequiresReceipt, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import {
  isCanonicalReferencePickReference,
  isValidNumericReferencePickCandidate,
  referencePickReferenceKey,
  referencePickTargetProofFor,
  referencePickAuthoredText,
  orderedReferencePickList,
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
import { referencePickHasExistingDuplicate } from "../../src/vscode/referencePickSeedIdentity";
import { planVscodeReferencePickSourceEdit, planVscodeReferencePickExplicitEdit } from "../../src/vscode/referencePickSourceEdit";
import type { CanonicalGeometrySourceReference } from "../../src/model/moduleSemanticCandidateBoundary";
import {
  currentCompiledSemanticSnapshotFor,
  type NuiLanguageAnalysisSession
} from "./languageAnalysisSession";
import {
  normalizedSourceFor,
  normalizedOffsetFromRaw,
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
  authoredDuplicateList:boolean;
  allowedNumericCandidates: readonly VscodeReferencePickNumericCandidate[] | null;
  sessionMode: "target-bound" | "browse";
  snapshot?: VscodeReferencePickSnapshotProvenance;
  browseReferences: readonly CanonicalGeometrySourceReference[];
  browseNumericCandidates: readonly VscodeReferencePickNumericCandidate[];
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
  stagedAuthoredGeometry,
  semanticSnapshot,
  validateSemanticSnapshot,
  preserveUnchangedSource,
  validateGraphDraftEdit,
  verifiedRetainedReferencesForStart,
  verifiedOrderedOccurrencesForStart,
  terminalGraphRoot,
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
    if (state && state.phase !== "finished") return null;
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
    const target = !browse && semantic?.compiled ? queryDslReferencePickTarget({ source, position: normalizedSourceOffset, semantic }) : null;
    if(target&&semantic?.compiled&&pureConstructionPickTargetRequiresReceipt(semantic.compiled,target)&&!validateGraphDraftEdit)return null;
    const targetProof = target ? referencePickTargetProofFor(source.normalizedSource, target) : null;
    if (!browse && (!targetProof || (expectedTargetProof && !sameReferencePickTargetProof(targetProof, expectedTargetProof)))) return null;

    const authoredList=targetProof&&orderedReferencePickList(targetProof,semantic?.compiled?.stagedRootScalarReferenceRoles);
    const authoredDuplicateList=!!(authoredList&&target&&semantic?.compiled&&
      referencePickHasExistingDuplicate(authoredList.entries.map(entry=>entry.reference),semantic.compiled,target));

    const request: VscodeReferencePickStartRequest = {
      type: "referencePickStartRequest",
      requestId,
      documentUri,
      documentVersion: document.version,
      normalizedSourceOffset,
      mode: browse ? "browse" : "target-bound",
      initialSelection: { from: normalizedOffsetFromRaw(rawSource, document.offsetAt(editor.selection.start)), to: normalizedOffsetFromRaw(rawSource, document.offsetAt(editor.selection.end)), oldText: document.getText(editor.selection) },
      targetProof,
      ...(initialDraftReferences !== undefined ? { initialDraftReferences: [...initialDraftReferences] } : {}),
      ...(initialNumericPropertyDraft ? { initialNumericPropertyDraft } : {}),
      ...(preserveSourceFocus ? { preserveSourceFocus: true } : {})
    };
    refusal=null;
    state = {
      request,
      phase: "waiting",
      sessionMode: browse ? "browse" : "target-bound",
      allowedCandidateReferences: null,
      retainedImmutableReferences: [],
      authoredDuplicateList,
      allowedNumericCandidates: null,
      browseReferences: [],
      browseNumericCandidates: []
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
        current.phase !== "waiting" ||
        !result.candidateReferences.every(isCanonicalReferencePickReference) ||
        (result.sessionMode !== "browse" && current.request.targetProof?.role === "numericPropertyBase" && (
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
      if (result.browseReferences && !result.browseReferences.every(isCanonicalReferencePickReference) ||
        result.browseNumericCandidates && !result.browseNumericCandidates.every(isValidNumericReferencePickCandidate)) { cancel(); return "rejected"; }
      if (current.request.mode === "browse" && result.sessionMode !== "browse") { cancel(); return "rejected"; }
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
        (!validateGraphDraftEdit||current.request.targetProof?.multiplicity!=="multiple"||result.sessionMode==="browse")){
        cancel();return "rejected";
      }
      current.orderedOccurrences=ordered;
      current.retainedImmutableReferences=retained;
      current.sessionMode = result.sessionMode ?? "target-bound";
      current.snapshot = result.snapshot;
      current.browseReferences = result.browseReferences ?? result.candidateReferences;
      current.browseNumericCandidates = result.browseNumericCandidates ?? result.numericCandidates ?? [];
      current.phase = "active";
      current.allowedCandidateReferences = [...result.candidateReferences];
      current.allowedNumericCandidates = result.numericCandidates ? [...result.numericCandidates] : null;
      return "started";
    }

    if (result.status === "copy" || result.status === "explicit-edit") {
      if (current.phase === "confirming" || current.phase === "applying") return "ignored";
      try {
      if (JSON.stringify(current.snapshot) !== JSON.stringify(result.snapshot)) return "rejected";
      if (current.phase !== "active" || !isCanonicalReferencePickReference(result.reference)) return "rejected";
      const selectedKey = referencePickReferenceKey(result.reference);
      const selected = current.browseReferences.find(reference => referencePickReferenceKey(reference) === selectedKey);
      const property = result.property;
      if (!selected || (property !== undefined && (selected.pointKey !== undefined ||
        !current.browseNumericCandidates.some(candidate => referencePickReferenceKey(candidate.reference) === selectedKey &&
          candidate.properties.includes(property))))) return "rejected";
      // The result identifies the published candidate; it cannot replace its authored-member spelling.
      if (result.status === "copy") {
        await writeCanonicalReferenceToClipboard(selected, property, stagedAuthoredGeometry);
        return "active";
      }
      if(current.orderedOccurrences||current.authoredDuplicateList)return "rejected";
      const canonicalText = referencePickAuthoredText(selected, property, stagedAuthoredGeometry);
      if (!isOpenDocument(document) || document.version !== current.request.documentVersion) { cancel(); return "stale"; }
      current.phase = "confirming";
      const beforeFocusSource = document.getText();
      const expectedVersion = document.version;
      const shown = await vscode.window.showTextDocument(document, { viewColumn: editor.viewColumn, preserveFocus: false, preview: false });
      if (state !== current || current.phase !== "confirming" || !sameDocumentUri(shown.document, documentUri) ||
        document.version !== expectedVersion || document.getText() !== beforeFocusSource) return "stale";
      const range = { from: normalizedOffsetFromRaw(beforeFocusSource, document.offsetAt(shown.selection.start)), to: normalizedOffsetFromRaw(beforeFocusSource, document.offsetAt(shown.selection.end)) };
      const source = normalizedSourceFor(beforeFocusSource);
      const proof = { documentUri, documentVersion: expectedVersion, range, oldText: source.slice(range.from, range.to), replacement: canonicalText };
      const action = range.from === range.to ? "Insert" : "Replace selection";
      const start = document.positionAt(rawOffsetFromNormalized(beforeFocusSource, range.from));
      const end = document.positionAt(rawOffsetFromNormalized(beforeFocusSource, range.to));
      const confirmed = await vscode.window.showInformationMessage(
        `${action} canonical reference in ${document.fileName}\nURI: ${documentUri}\nVersion: ${expectedVersion}\nRange: ${start.line + 1}:${start.character + 1}–${end.line + 1}:${end.character + 1}\nExisting text: ${JSON.stringify(proof.oldText)}\nInsert text: ${JSON.stringify(canonicalText)}`,
        { modal: true, detail: "To choose another range, cancel, select the caret or text in this Source file, then use Insert into Source again. Semantic diagnostics remain active." }, action
      );
      if (state !== current || current.phase !== "confirming") return "stale";
      if (confirmed !== action) { current.phase = "active"; return "active"; }
      if (validateSemanticSnapshot && !await validateSemanticSnapshot()) { cancel(); return "stale"; }
      const plan = planVscodeReferencePickExplicitEdit(proof, { documentUri: shown.document.uri.toString(), documentVersion: document.version, source: normalizedSourceFor(document.getText()), canonicalText });
      if (state !== current || current.phase !== "confirming" || !isOpenDocument(document) || !plan ||
        shown.document !== document || vscode.window.activeTextEditor !== shown ||
        document.offsetAt(shown.selection.start) !== document.offsetAt(start) || document.offsetAt(shown.selection.end) !== document.offsetAt(end)) { cancel(); return "stale"; }
      current.phase = "applying";
      const editRange = vscodeRangeForNormalized(document, document.getText(), plan.range);
      // TextEditor.edit binds the native transaction to this editor/document;
      // the builder runs synchronously and VS Code checks its document version.
      const applied = await shown.edit(builder => builder.replace(editRange, plan.replacement), { undoStopBefore: true, undoStopAfter: true });
      const rawStart = rawOffsetFromNormalized(beforeFocusSource, range.from), rawEnd = rawOffsetFromNormalized(beforeFocusSource, range.to);
      const expected = beforeFocusSource.slice(0, rawStart) + canonicalText + beforeFocusSource.slice(rawEnd);
      postMessage({ type: "referencePickCancelRequest", requestId: current.request.requestId, documentUri, documentVersion: current.request.documentVersion });
      finish();
      return applied && document.getText() === expected ? "applied" : "rejected";
      } catch { cancel(); return "rejected"; }
    }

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
      current.phase !== "active" || current.sessionMode !== "target-bound" ||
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
      ...(numericProperty ? { numericProperty } : {}),
      ...(current.allowedNumericCandidates ? { allowedNumericCandidates: current.allowedNumericCandidates } : {})
    });
    if (!plan) {
      return reject("candidate-or-target");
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
