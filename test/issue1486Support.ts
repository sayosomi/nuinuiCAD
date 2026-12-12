import { createHash } from "node:crypto";
import { posix } from "node:path";
import { compileDslDocument, createModuleRuntimeContext, parseDslSnapshot } from "@nuinuicad/nui-language";
import { reconcileStatements } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, buildMultiDocumentSemanticOccurrenceIndex,
  createMultiDocumentModuleRenameDocumentProof, documentIdFromHost, moduleDeclarationContributor,
  projectMultiDocumentModuleSemanticDocumentView, savedSourceFingerprintFromHost,
  type RootCurrentSourceSnapshot, type MultiDocumentImportGraph, type MultiDocumentSourceSnapshot,
  type MultiDocumentSemanticOccurrenceIndex
} from "@nuinuicad/nui-language/workspace";
import primary from "./fixtures/issue1486/primary.json";
import { canonicalRegressionRanges, canonicalRegressionSource } from "./canonicalRegressionSource";
export type Case = typeof primary[number];
export type Range = { from: number; to: number };
export const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export const id = (file: string) => documentIdFromHost(`/issue1486/${file}`);
export const current = (file: string, text: string, revision = 1): RootCurrentSourceSnapshot => ({
  kind: "root-current", documentId: id(file), normalizedSource: text, sourceRevision: revision
});
export const saved = (file: string, text: string) => ({
  kind: "dependency-saved" as const, documentId: id(file), normalizedSource: text,
  savedSourceFingerprint: savedSourceFingerprintFromHost(hash(text))
});
export const idsFor = (file: string, text: string, authored?: true) => {
  let counter = 0;
  return reconcileStatements({ oldStatements: [], oldLines: [], oldElementIds: new Map(), oldStatementIds: new Map(),
    newStatements: parseDslSnapshot({ normalizedSource: text, sourceRevision: 1 }, authored).statements, newLines: text.split("\n")
  }, { createStatementId: kind => `${file}:${kind}:${++counter}` }).assignedIds;
};
export const graphInput = (files: Record<string, string>, root: string, revision = 1, authored?: true) => ({
  ...(authored ? { stagedAuthoredEndpoint: authored } : {}),
  root: current(root, files[root]!, revision), declarationContributors: [moduleDeclarationContributor],
  rootStatementIdByStatementIndex: idsFor(root, files[root]!, authored),
  savedDependencyStatementIdsForDocument: (source: MultiDocumentSourceSnapshot) => idsFor(posix.basename(source.documentId), source.normalizedSource, authored),
  loader: { async loadSavedDependency(importer: string, relative: string) {
    const file = posix.basename(posix.join(posix.dirname(importer), relative));
    return files[file] === undefined ? { status: "failed" as const, reason: "missing" as const }
      : { status: "loaded" as const, snapshot: saved(file, files[file]) };
  } }
});
export const compileGraph = (graph: MultiDocumentImportGraph, authored?: true) => {
  const semanticsOptions = authored ? { stagedRootScalarReferenceRoles: authored } : {};
  const analysis = analyzeMultiDocumentModuleSemantics(graph, semanticsOptions);
  const node = graph.nodes.get(graph.rootDocumentId)!;
  const compiled = compileDslDocument(graph.rootSource.normalizedSource, {
    ...semanticsOptions,
    preparsed: node.artifact.parsed, sourceRevision: graph.rootSource.sourceRevision,
    assignedStatementIds: node.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analysis)
  });
  const view = projectMultiDocumentModuleSemanticDocumentView({ source: graph.rootSource, compiled });
  return { graph, analysis, compiled, view, index: buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [view] }) };
};
export const bundle = async (files: Record<string, string>, root: string, revision = 1, authored?: true) =>
  compileGraph(await buildMultiDocumentImportGraph(graphInput(files, root, revision, authored)), authored);
export const authoredGraphInput = (files: Record<string, string>, root: string, revision = 1) =>
  graphInput(files, root, revision, true);
export const compileAuthoredGraph = (graph: MultiDocumentImportGraph) => compileGraph(graph, true);
export const authoredBundle = (files: Record<string, string>, root: string, revision = 1) =>
  bundle(files, root, revision, true);
// The archived selection oracle is independent of the compiler. Project it
// only through these authored punctuation edits, leaving imported :: intact.
const punctuationEdits = (source: string) =>
  [...source.matchAll(/\b(?:(?:one|two|inside)(::)(?=out\b)|box\.anchor(\.)(?=y\b))/g)].map(match => {
    const separator = match[1] ?? match[2]!;
    const to = match.index + match[0].length;
    return { from: to - separator.length, to, replacement: separator === "::" ? "." : "#" };
  });
const authoredReplaySource = (archived: string) => {
  const current = canonicalRegressionSource(archived);
  return punctuationEdits(current).reduceRight((text, edit) =>
    text.slice(0, edit.from) + edit.replacement + text.slice(edit.to), current);
};
export const authoredReplayFiles = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([file, text]) => [file, authoredReplaySource(text)]));
export const texts = (row: Case) => authoredReplayFiles(Object.fromEntries(Object.entries(row.files)
  .map(([file, source]) => [file, source.text])));
export const replayRanges = <T extends Range>(archived: string, ranges: readonly T[]): T[] => {
  const edits = punctuationEdits(canonicalRegressionSource(archived));
  const current = authoredReplaySource(archived);
  const project = (offset: number) => offset + edits.reduce((delta, edit) =>
    delta + (edit.to <= offset ? edit.replacement.length - (edit.to - edit.from) : 0), 0);
  return canonicalRegressionRanges(archived, ranges).map((range, index) => {
    if (edits.some(edit => edit.from < range.to && range.from < edit.to)) throw new Error("An archived identifier overlaps punctuation");
    const from = project(range.from);
    const to = project(range.to);
    const prior = ranges[index]!;
    if (current.slice(from, to) !== archived.slice(prior.from, prior.to)) throw new Error("An archived identifier was not preserved");
    return { ...range, from, to };
  });
};
export const ranges = (row: Case, file: string, key: string): Range[] => {
  const source = (row.files as Record<string, { text: string; ranges: Record<string, Range[]> }>)[file];
  return source ? replayRanges(source.text, source.ranges[key] ?? []) : [];
};
export const snapshots = (row: Case) => ({ ...row, source: texts(row) });
export type Bundle = Awaited<ReturnType<typeof bundle>>;
export const proofFor = (bundles: Bundle[]) => createMultiDocumentModuleRenameDocumentProof({
  graph: findBundle(bundles, "root.nui").graph, analysis: findBundle(bundles, "root.nui").analysis, graphs: bundles.slice(1).map(b => b.graph),
  compiledByDocument: new Map(bundles.map(b => [b.graph.rootDocumentId, b.compiled]))
});
export const findBundle = (bundles: Bundle[], file: string) => bundles.find(b => b.graph.rootDocumentId === id(file))!;
export const publicIndex = (b: Bundle, record: boolean): MultiDocumentSemanticOccurrenceIndex => record
  ? buildMultiDocumentSemanticOccurrenceIndex({ graph: b.graph }) : b.index;
