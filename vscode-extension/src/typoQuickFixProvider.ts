import * as vscode from "vscode";
import {
  isDslTypoSuggestionDiagnosticCode,
  nuiDiagnosticFingerprintFor, sameNuiDiagnosticFingerprint, nuiDiagnosticFingerprintKey, nuiDiagnosticRangesIntersect,
  type NuiDiagnosticFingerprint,
  type DslTypoSuggestionDiagnosticCode,
  type NuiLanguageSession,
  type NuiQuickFixPlan
} from "@nuinuicad/nui-language";
import { createTranslator, resolveLocale } from "./localization";
import { nativeShowQuickPick } from "./nativeQuickInput";
import { normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";
import { typoSuggestionTranslationCatalog } from "./typoSuggestionLocalization";

export const nuiTypoQuickFixSelector: vscode.DocumentSelector = {
  language: "nui",
  scheme: "file"
};

export const NUI_TYPO_QUICK_FIX_APPLY_COMMAND = "nuinuiCAD.applyTypoQuickFix";
const SEARCH = "search-typo-corrections";

type Fingerprint = NuiDiagnosticFingerprint<DslTypoSuggestionDiagnosticCode>;

type SearchPayload = {
  kind: typeof SEARCH;
  uri: string;
  documentVersion: number;
  rawSource: string;
  sourceRevision: number;
  documentIdentity: number;
  sessionIdentity: number;
  compilationIdentity: number;
  targetDiagnostic: Fingerprint;
  targetKey: string;
};

export type NuiTypoQuickFixSessionFor = (document: vscode.TextDocument) => NuiLanguageSession;
type TypoPlan = Extract<NuiQuickFixPlan, { kind: "typo-suggestion" }>;
const supported = (document: vscode.TextDocument) =>
  document.uri.scheme === "file" && document.fileName.endsWith(".nui");
const fingerprintFor = (value:unknown):Fingerprint|undefined =>
  nuiDiagnosticFingerprintFor(value,isDslTypoSuggestionDiagnosticCode);
const identities = new WeakMap<object, number>();
let nextIdentity = 0;
const identityOf = (owner: object): number => {
  const existing = identities.get(owner);
  if (existing !== undefined) return existing;
  const id = ++nextIdentity;
  identities.set(owner, id);
  return id;
};

const vscodeDisplayLanguage = () => vscode.env?.language ?? "en";
const translationFor = (locale: string) =>
  createTranslator(typoSuggestionTranslationCatalog, resolveLocale(locale));

export const createNuiTypoQuickFixProvider = (
  sessionFor: NuiTypoQuickFixSessionFor,
  displayLanguageFor: () => string = vscodeDisplayLanguage
): vscode.CodeActionProvider => ({
  provideCodeActions: (document, range, context, token) => {
    if (!supported(document) || token?.isCancellationRequested ||
        (context.only && !context.only.contains(vscode.CodeActionKind.QuickFix))) return [];

    const candidates = context.diagnostics.filter(d =>
      d.source === "nuinuiCAD" && typeof d.code === "string" && isDslTypoSuggestionDiagnosticCode(d.code) &&
      (!range || nuiDiagnosticRangesIntersect(range, d.range)));
    if (!candidates.length) return [];

    const uri = document.uri.toString();
    const documentVersion = document.version;
    const rawSource = document.getText();
    const session = sessionFor(document);
    if (session.getSource() !== rawSource) session.replaceSource(rawSource);
    const sourceRevision = session.getSourceRevision();
    const compilationIdentity = identityOf(session.quickFixCompilationIdentity());
    if (token?.isCancellationRequested || document.version !== documentVersion ||
        document.uri.toString() !== uri || document.getText() !== rawSource) return [];

    const title = translationFor(displayLanguageFor())("typoSuggestion.search");
    const actions: vscode.CodeAction[] = [];
    const seen = new Set<vscode.Diagnostic>();
    for (const diagnostic of session.diagnostics()) {
      const fingerprint = fingerprintFor(diagnostic);
      const target = fingerprint && candidates.find(d => sameNuiDiagnosticFingerprint(fingerprint, d));
      if (!fingerprint || !target || seen.has(target)) continue;
      seen.add(target);
      const payload: SearchPayload = {
        kind: SEARCH, uri, documentVersion, rawSource, sourceRevision,
        documentIdentity: identityOf(document), sessionIdentity: identityOf(session), compilationIdentity,
        targetDiagnostic: fingerprint, targetKey: nuiDiagnosticFingerprintKey(fingerprint)
      };
      const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
      action.diagnostics = [target];
      action.isPreferred = false;
      action.command = { command: NUI_TYPO_QUICK_FIX_APPLY_COMMAND, title, arguments: [payload] };
      actions.push(action);
    }
    return actions;
  }
});

const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isFingerprint = (value:unknown):value is Fingerprint => !!fingerprintFor(value);
const isSearchPayload = (value: unknown): value is SearchPayload => {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<SearchPayload>;
  return p.kind === SEARCH && typeof p.uri === "string" && typeof p.rawSource === "string" &&
    isIndex(p.documentVersion) && isIndex(p.sourceRevision) && isIndex(p.documentIdentity) &&
    isIndex(p.sessionIdentity) && isIndex(p.compilationIdentity) && isFingerprint(p.targetDiagnostic) &&
    p.targetKey === nuiDiagnosticFingerprintKey(p.targetDiagnostic) &&
    !("candidate" in value) && !("replacementRange" in value) && !("expectedTypedText" in value);
};

const currentDocument = (uri: string) => vscode.workspace.textDocuments.find(d => d.uri.toString() === uri);
const samePlan = (a: TypoPlan, b: TypoPlan) =>
  a.sourceRevision === b.sourceRevision &&
  a.candidate.kind === b.candidate.kind &&
  a.candidate.label === b.candidate.label &&
  a.candidate.identity === b.candidate.identity &&
  a.edit.from === b.edit.from && a.edit.to === b.edit.to &&
  a.edit.expectedText === b.edit.expectedText && a.edit.newText === b.edit.newText;

export const createNuiTypoQuickFixApplyHandler = (
  sessionFor: NuiTypoQuickFixSessionFor,
  displayLanguageFor: () => string = vscodeDisplayLanguage
): (payload: unknown) => Promise<void> => {
  let generation = 0;
  return async (rawPayload) => {
    if (!isSearchPayload(rawPayload)) return;
    const payload = rawPayload;
    const document = currentDocument(payload.uri);
    if (!document || !supported(document) || identities.get(document) !== payload.documentIdentity) return;
    const exactDocument = () => currentDocument(payload.uri) === document &&
      document.version === payload.documentVersion && document.getText() === payload.rawSource;
    if (!exactDocument()) return;

    const exactSession = () => {
      if (!exactDocument()) return null;
      try {
        const session = sessionFor(document);
        return identities.get(session) === payload.sessionIdentity &&
          session.getSource() === payload.rawSource && session.getSourceRevision() === payload.sourceRevision &&
          identities.get(session.quickFixCompilationIdentity()) === payload.compilationIdentity
          ? session : null;
      } catch {
        return null;
      }
    };
    const session = exactSession();
    if (!session || !session.diagnostics().some(d => sameNuiDiagnosticFingerprint(payload.targetDiagnostic, d))) return;
    if (exactSession() !== session) return;

    const request = ++generation;
    const plansFor = () => session.quickFixes(payload.targetDiagnostic).filter(
      (plan): plan is TypoPlan => plan.kind === "typo-suggestion" && plan.sourceRevision === payload.sourceRevision
    );
    const plans = plansFor();
    const translate = translationFor(displayLanguageFor());
    if (!plans.length) {
      await vscode.window.showInformationMessage(translate("typoSuggestion.none"));
      return;
    }

    const choices = new Map(plans.map(plan => [
      { label: plan.candidate.label },
      { ...plan, candidate: { ...plan.candidate }, edit: { ...plan.edit } }
    ] as const));
    const items = [...choices.keys()];
    const selected = await nativeShowQuickPick(items, { title: translate("typoSuggestion.select") });
    const selectedPlan = selected ? choices.get(selected) : undefined;
    if (!selectedPlan || request !== generation || exactSession() !== session) return;

    const plan = plansFor().find(candidate => samePlan(selectedPlan, candidate));
    if (!plan) return;
    const { edit } = plan;
    const normalized = normalizedSourceFor(payload.rawSource);
    if (!isIndex(edit.from) || !isIndex(edit.to) || edit.from >= edit.to || edit.to > normalized.length ||
        normalized.slice(edit.from, edit.to) !== edit.expectedText || edit.newText !== plan.candidate.label ||
        request !== generation || exactSession() !== session) return;

    const workspaceEdit = new vscode.WorkspaceEdit();
    workspaceEdit.replace(document.uri, vscodeRangeForNormalized(document, payload.rawSource, edit), edit.newText);
    await vscode.workspace.applyEdit(workspaceEdit);
  };
};
