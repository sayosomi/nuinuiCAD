import * as vscode from "vscode";
import type { CompilerDiagnostic, CompilerDiagnosticRelatedInformation } from "./compilerDiagnostics";
import { diagnosticMessageFor, diagnosticRelatedTextFor } from "./diagnosticLocalization";

type DiagnosticContent = Pick<CompilerDiagnostic,"severity"|"message"|"presentation"|"suffixPresentation"|"code">;
type ResolvedRelatedDiagnostic = Pick<CompilerDiagnosticRelatedInformation,"message"|"presentation"> & {
  location: vscode.Location;
};

/** Shared Problems presentation after the owning path has proved every
 * document, version and physical range. This function never resolves a range
 * or decides which diagnostic is current. */
export const presentVscodeDiagnostic = (
  diagnostic: DiagnosticContent,
  range: vscode.Range,
  source: string,
  related: readonly ResolvedRelatedDiagnostic[],
  displayLanguage: string
): vscode.Diagnostic => {
  const result = new vscode.Diagnostic(
    range, diagnosticMessageFor(diagnostic,displayLanguage),
    diagnostic.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
  );
  if (diagnostic.code !== undefined) result.code = diagnostic.code;
  result.source = source;
  if (related.length) result.relatedInformation = related.map(row=>
    new vscode.DiagnosticRelatedInformation(row.location,diagnosticRelatedTextFor(row,displayLanguage)));
  return result;
};
