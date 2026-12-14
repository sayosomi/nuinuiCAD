import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AutomationDocument } from "@nuinuicad/nui-language/document";
import { analyzeDslLintDiagnostics, compileDslDocument, createModuleRuntimeContext, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { DslDiagnostic, DslDiagnosticRelatedInformation, DslStatement } from "@nuinuicad/nui-language";
import type { DslPhysicalSpan, SourceSnapshot } from "@nuinuicad/nui-language";
import type { CadElement, ElementId } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentLintDiagnostics,
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  qualifySourceLocation,
  savedSourceFingerprintFromHost,
  sourceIdentityOf,
  type DocumentQualifiedSourceLocation,
  type MultiDocumentSavedSourceLoader
} from "@nuinuicad/nui-language/workspace";

export type SourcePositionDto = {
  offset: number;
  line: number;
  column: number;
};

export type SourceRangeSegmentDto = {
  from: SourcePositionDto;
  to: SourcePositionDto;
};

export type SourceRangeDto = {
  sourceRevision: number;
  segments: SourceRangeSegmentDto[];
};

export const SOURCE_POSITION_INDEXING = {
  offset: "zero-based UTF-16 code units in CRLF-normalized source",
  line: "one-based",
  column: "one-based UTF-16 code units in CRLF-normalized source"
} as const;

export type DiagnosticDto = Omit<DslDiagnostic, "sourceRevision" | "relatedInformation"> & {
  sourceRevision: number;
  range?: SourceRangeDto;
  relatedInformation?: Array<DslDiagnosticRelatedInformation & {
    range: SourceRangeDto;
  }>;
};

export type DeclarationSummaryDto = {
  kind: DslStatement["kind"];
  name: string | null;
  from: number;
  to: number;
  line: number;
  endLine: number;
  elementType?: string | null;
  category?: string;
  construction?: string;
  bindingKind?: "const" | "let";
  moduleName?: string;
};

export type ElementSummaryDto = Pick<CadElement, "id" | "name" | "type" | "activity"> & {
  parentGroupId?: string;
};

export type FreshNuiDocumentSnapshot = {
  path: string;
  sourceIdentity: {
    algorithm: "sha256";
    hash: string;
    byteLength: number;
    normalizedLength: number;
  };
  source: SourceSnapshot;
  currentCompiled: CompiledDslDocument;
  compileStatus: "valid" | "warning" | "fatal";
  currentSemanticsAvailable: boolean;
  automationRevision: number;
  automationCompiledRevision: number;
  lineStarts: readonly number[];
};

export type DocumentInspectDto = {
  path: string;
  sourceIdentity: FreshNuiDocumentSnapshot["sourceIdentity"];
  lifecycle: {
    sourceRevision: number;
    automationRevision: number;
    automationCompiledRevision: number;
    currentCompiledSourceRevision: number;
  };
  compileStatus: "valid" | "warning" | "fatal";
  currentSemantics: {
    available: boolean;
    sourceRevision: number | null;
  };
  diagnostics: {
    compile: DiagnosticDto[];
    binding: DiagnosticDto[];
    lint: DiagnosticDto[];
    /** Dependency errors use the saved document's authority and offsets, not root coordinates. */
    dependencies?: Array<{
      severity: "error";
      code: string;
      message: string;
      presentation?: DslDiagnostic["presentation"];
      location: DocumentQualifiedSourceLocation;
    }>;
  };
  summary: {
    declarations: DeclarationSummaryDto[];
    elements: ElementSummaryDto[];
  };
};

const normalizedSourceFor = (sourceText: string): string => sourceText.replace(/\r\n/g, "\n");

const documentIdForPath = (filePath: string) => documentIdFromHost(pathToFileURL(filePath).toString());

const validRelativeImportPath = (importPath: string): boolean =>
  !path.isAbsolute(importPath) &&
  !importPath.includes("\0") &&
  (importPath.startsWith("./") || importPath.startsWith("../")) &&
  importPath.endsWith(".nui");

const fileNotFound = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown };
  return candidate.code === "ENOENT";
};

const multiDocumentSavedLoaderFor = (): MultiDocumentSavedSourceLoader => ({
  loadSavedDependency: async (importerDocumentId, validatedRelativePath) => {
    if (!validRelativeImportPath(validatedRelativePath)) {
      return { status: "failed", reason: "root-unaddressable" };
    }

    let importerPath: string;
    try {
      importerPath = fileURLToPath(String(importerDocumentId));
    } catch {
      return { status: "failed", reason: "root-unaddressable" };
    }

    try {
      const targetPath = await realpath(path.resolve(path.dirname(importerPath), validatedRelativePath));
      const bytes = await readFile(targetPath);
      return {
        status: "loaded",
        snapshot: {
          kind: "dependency-saved" as const,
          documentId: documentIdForPath(targetPath),
          normalizedSource: normalizedSourceFor(bytes.toString("utf8")),
          savedSourceFingerprint: savedSourceFingerprintFromHost(
            `sha256:${createHash("sha256").update(bytes).digest("hex")}`
          )
        }
      };
    } catch (error) {
      return {
        status: "failed",
        reason: fileNotFound(error) ? "missing" : "unreadable",
        message: error instanceof Error ? error.message : String(error)
      };
    }
  }
});

export const stableSnapshotElementId = (
  sourceHash: string,
  statementIndex: number,
  elementType: string
): ElementId => `${elementType}-mcp-${sourceHash}-${statementIndex}`;

export const stableSnapshotStatementId = (
  sourceHash: string,
  statementIndex: number
): string => `statement:mcp:${sourceHash}:${statementIndex}`;

const recompileWithStableSnapshotIds = (
  sourceText: string,
  sourceHash: string,
  compiled: CompiledDslDocument,
  stagedRootScalarReferenceRoles?: true
): CompiledDslDocument => {
  if (!compiled.document || !compiled.statementMap) return compiled;

  const elementTypeById = new Map(
    compiled.document.elements.map((element) => [element.id, element.type] as const)
  );
  const assignedElementIds = new Map<number, ElementId>();
  const assignedStatementIds = new Map<number, string>();

  for (const statementIndex of compiled.statementMap.statementIdByStatementIndex?.keys() ?? []) {
    assignedStatementIds.set(statementIndex, stableSnapshotStatementId(sourceHash, statementIndex));
  }
  for (const [statementIndex, currentElementId] of compiled.statementMap.elementIdByStatementIndex) {
    const stableElementId = stableSnapshotElementId(
      sourceHash,
      statementIndex,
      elementTypeById.get(currentElementId) ?? "element"
    );
    assignedElementIds.set(statementIndex, stableElementId);
    assignedStatementIds.set(statementIndex, stableElementId);
  }

  return compileDslDocument(sourceText, {
    assignedElementIds,
    assignedStatementIds,
    sourceRevision: compiled.spans.sourceMap.sourceRevision,
    stagedRootScalarReferenceRoles
  });
};

const compileStatusFor = (compiled: CompiledDslDocument): "valid" | "warning" | "fatal" => {
  if (!compiled.document || !compiled.statementMap) return "fatal";
  return compiled.diagnostics.some((item) => item.severity === "warning") ? "warning" : "valid";
};

const lineStartsFor = (source: string): number[] => {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return starts;
};

const positionAt = (
  lineStarts: readonly number[],
  sourceLength: number,
  offset: number
): SourcePositionDto => {
  const bounded = Math.max(0, Math.min(offset, sourceLength));
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (lineStarts[middle]! <= bounded) low = middle + 1;
    else high = middle - 1;
  }
  const lineIndex = Math.max(0, high);
  const lineStart = lineStarts[lineIndex] ?? 0;
  return {
    offset: bounded,
    line: lineIndex + 1,
    column: bounded - lineStart + 1
  };
};

const rangeDto = (
  span: DslPhysicalSpan,
  normalizedSource: string,
  lineStarts: readonly number[]
): SourceRangeDto => ({
  sourceRevision: span.sourceRevision,
  segments: span.segments.map((segment) => ({
    from: positionAt(lineStarts, normalizedSource.length, segment.from),
    to: positionAt(lineStarts, normalizedSource.length, segment.to)
  }))
});

export const sourceRangeDtoFromOffsets = (
  snapshot: FreshNuiDocumentSnapshot,
  range: { from: number; to: number }
): SourceRangeDto => ({
  sourceRevision: snapshot.source.sourceRevision,
  segments: [{
    from: positionAt(snapshot.lineStarts, snapshot.source.normalizedSource.length, range.from),
    to: positionAt(snapshot.lineStarts, snapshot.source.normalizedSource.length, range.to)
  }]
});

const diagnosticDto = (
  diagnostic: DslDiagnostic,
  currentSourceRevision: number,
  normalizedSource: string,
  lineStarts: readonly number[]
): DiagnosticDto => {
  const { relatedInformation, sourceRevision, ...rest } = diagnostic;
  return {
    ...rest,
    sourceRevision: sourceRevision ?? currentSourceRevision,
    ...(diagnostic.physicalSpan
      ? { range: rangeDto(diagnostic.physicalSpan, normalizedSource, lineStarts) }
      : {}),
    ...(relatedInformation
      ? {
          relatedInformation: relatedInformation.map((related) => ({
            ...related,
            range: rangeDto(related.physicalSpan, normalizedSource, lineStarts)
          }))
        }
      : {})
  };
};

const declarationSummary = (statement: DslStatement): DeclarationSummaryDto | null => {
  if (["version", "set", "atStop", "place", "modifierProfileBlock", "modifierProperty", "blockEnd", "blockElse"].includes(statement.kind)) {
    return null;
  }

  const base: DeclarationSummaryDto = {
    kind: statement.kind,
    name: statement.name || null,
    from: statement.documentRange.from,
    to: statement.documentRange.to,
    line: statement.line,
    endLine: statement.endLine
  };

  if (statement.kind === "element") {
    return {
      ...base,
      elementType: statement.type,
      category: statement.category,
      construction: statement.construction
    };
  }
  if (statement.kind === "typedDeclaration") {
    return { ...base, bindingKind: statement.bindingKind };
  }
  if (statement.kind === "moduleInstance") {
    return { ...base, moduleName: statement.moduleName };
  }
  return base;
};

const elementSummary = (element: CadElement): ElementSummaryDto => ({
  id: element.id,
  name: element.name,
  type: element.type,
  activity: element.activity,
  ...(element.parentGroupId ? { parentGroupId: element.parentGroupId } : {})
});

export class DocumentInspectInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentInspectInputError";
  }
}

export const loadFreshNuiDocumentSnapshot = async (
  requestedPath: string,
  operationName = "document_inspect",
  stagedRootScalarReferenceRoles?: true
): Promise<FreshNuiDocumentSnapshot> => {
  if (!path.isAbsolute(requestedPath)) {
    throw new DocumentInspectInputError(`${operationName} requires an absolute .nui path.`);
  }
  if (path.extname(requestedPath).toLowerCase() !== ".nui") {
    throw new DocumentInspectInputError(`${operationName} accepts only .nui files.`);
  }

  let canonicalPath: string;
  try {
    canonicalPath = await realpath(requestedPath);
  } catch {
    throw new DocumentInspectInputError(`Document does not exist: ${requestedPath}`);
  }

  const fileStat = await stat(canonicalPath);
  if (!fileStat.isFile()) {
    throw new DocumentInspectInputError(`Document is not a file: ${requestedPath}`);
  }

  const bytes = await readFile(canonicalPath);
  const sourceText = bytes.toString("utf8");
  const normalizedSource = normalizedSourceFor(sourceText);
  const sourceHash = createHash("sha256").update(bytes).digest("hex");
  const document = AutomationDocument.fromSource(sourceText, stagedRootScalarReferenceRoles);
  const state = document.getState();
  const currentCompiled = recompileWithStableSnapshotIds(sourceText, sourceHash, state.currentCompiled, state.stagedRootScalarReferenceRoles);
  const currentSourceRevision = currentCompiled.spans.sourceMap.sourceRevision;
  const compileStatus = compileStatusFor(currentCompiled);
  const currentSemanticsAvailable = compileStatus !== "fatal";

  return {
    path: canonicalPath,
    sourceIdentity: {
      algorithm: "sha256",
      hash: sourceHash,
      byteLength: bytes.byteLength,
      normalizedLength: normalizedSource.length
    },
    source: {
      normalizedSource,
      sourceRevision: currentSourceRevision
    },
    currentCompiled,
    compileStatus,
    currentSemanticsAvailable,
    automationRevision: state.revision,
    automationCompiledRevision: state.compiledRevision,
    lineStarts: lineStartsFor(normalizedSource)
  };
};

export const inspectNuiDocument = async (
  requestedPath: string,
  stagedRootScalarReferenceRoles?: true
): Promise<DocumentInspectDto> => {
  const snapshot = await loadFreshNuiDocumentSnapshot(requestedPath, "document_inspect", stagedRootScalarReferenceRoles);
  const { source, lineStarts } = snapshot;
  const localCompiled = snapshot.currentCompiled;
  // Even a failed standalone attempt has the authored statement positions.
  // Stable root IDs must be set before resolving the graph, not rewritten
  // after it has attached identities to import edges and semantic owners.
  const rootIds = localCompiled.statementMap?.statementIdByStatementIndex ??
    (localCompiled.statements.some(statement => statement.kind === "import")
      ? new Map(localCompiled.statements.map((statement, index) => [
        index, statement.kind === "element"
          ? stableSnapshotElementId(snapshot.sourceIdentity.hash, index, statement.type ?? "element")
          : stableSnapshotStatementId(snapshot.sourceIdentity.hash, index)
      ]))
      : undefined);

  const rootDocumentId = documentIdForPath(snapshot.path);
  const graph = await buildMultiDocumentImportGraph({
    root: {
      kind: "root-current",
      documentId: rootDocumentId,
      normalizedSource: source.normalizedSource,
      sourceRevision: source.sourceRevision
    },
    loader: multiDocumentSavedLoaderFor(),
    declarationContributors: [moduleDeclarationContributor],
    stagedAuthoredEndpoint: stagedRootScalarReferenceRoles,
    rootStatementIdByStatementIndex: rootIds
  });
  const root = graph.nodes.get(rootDocumentId);
  const exampleImports = root?.artifact.imports.filter(directive =>
    root.artifact.parsed.statements[directive.statementIndex]?.enclosing
  ) ?? [];
  let currentCompiled = localCompiled;
  let graphCompileUnavailable = false;
  let moduleAnalysis: ReturnType<typeof analyzeMultiDocumentModuleSemantics> | undefined;
  // Use the existing authoring graph and its already-parsed exact root.
  // Do not construct a second graph or change the edit/evaluate snapshot API.
  if (root?.imports.length) {
    if (graph.valid && root.valid && root.artifact.source === graph.rootSource) {
      moduleAnalysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles });
      const context = createModuleRuntimeContext(graph, moduleAnalysis);
      if (context.valid || context.isolatedRootTransformCopyDiagnostic) {
        currentCompiled = compileDslDocument(source.normalizedSource, {
          preparsed: root.artifact.parsed,
          assignedStatementIds: root.artifact.statementIdByStatementIndex,
          sourceRevision: source.sourceRevision,
          stagedRootScalarReferenceRoles,
          moduleRuntimeContext: context
        });
      } else graphCompileUnavailable = exampleImports.length > 0;
    } else graphCompileUnavailable = exampleImports.length > 0;
  }
  const compileStatus = graphCompileUnavailable ? "fatal" : compileStatusFor(currentCompiled);
  const currentSemanticsAvailable = compileStatus !== "fatal";
  const declarations = currentCompiled.statements
    .map(declarationSummary)
    .filter((item): item is DeclarationSummaryDto => item !== null);
  const graphNodes = graphCompileUnavailable ? [...graph.nodes.values()] : [];
  const currentRootBoundDiagnostics: DslDiagnostic[] = [];
  const savedBoundDiagnostics = graphNodes.flatMap(node => {
    const { source: owner, parsed } = node.artifact;
    if (node.documentId !== owner.documentId) return [];
    const revision = parsed.sourceMap.sourceRevision;
    return node.artifact.sourceLexicalNamespace.diagnostics.flatMap(diagnostic => {
      const span = diagnostic.physicalSpan;
      if (diagnostic.severity !== "error" || !span || span.sourceRevision !== revision ||
          (diagnostic.sourceRevision !== undefined && diagnostic.sourceRevision !== revision) ||
          !span.segments.length || span.segments.some(({ from, to }) =>
            from < 0 || to <= from || to > owner.normalizedSource.length)) return [];
      if (owner.kind === "root-current") {
        if (owner === graph.rootSource && owner.sourceRevision === revision) {
          currentRootBoundDiagnostics.push({ ...diagnostic, sourceRevision: revision });
        }
        return [];
      }
      // The saved diagnostic response has one exact range. Do not widen it across trivia.
      const [range] = span.segments;
      if (span.segments.length !== 1 || !range || !diagnostic.code) return [];
      return [{
        code: diagnostic.code, message: diagnostic.message, presentation: diagnostic.presentation,
        location: qualifySourceLocation(sourceIdentityOf(owner), range)
      }];
    });
  });
  const unavailableGraphDiagnostics = graphCompileUnavailable
    ? [...graph.diagnostics, ...(moduleAnalysis?.diagnostics ?? []),
      ...graphNodes.flatMap(node => node.publicApiDiagnostics), ...savedBoundDiagnostics]
    : [];
  const isCurrentRootRange = ({ source: owner, range }: DocumentQualifiedSourceLocation): boolean =>
    owner.kind === "root-current" && owner.documentId === rootDocumentId &&
    owner.sourceRevision === source.sourceRevision && range.from >= 0 &&
    range.to <= source.normalizedSource.length && range.to > range.from;
  const graphRootDiagnostics = unavailableGraphDiagnostics.flatMap(diagnostic => {
    const { location } = diagnostic;
    if (!isCurrentRootRange(location)) return [];
    const position = positionAt(lineStarts, source.normalizedSource.length, location.range.from);
    return [diagnosticDto({
      severity: "error", code: diagnostic.code, message: diagnostic.message, presentation: diagnostic.presentation,
      line: position.line, column: position.column, sourceRevision: source.sourceRevision,
      physicalSpan: { sourceRevision: source.sourceRevision, segments: [location.range] }, exactSpanOnly: true
    }, source.sourceRevision, source.normalizedSource, lineStarts)];
  });
  const dependencyDiagnostics = unavailableGraphDiagnostics.flatMap(({ code, message, presentation, location }) => {
    const { source: owner, range } = location;
    if (owner.kind !== "dependency-saved") return [];
    const saved = graph.nodes.get(owner.documentId)?.artifact.source;
    if (saved?.kind !== "dependency-saved" || saved.savedSourceFingerprint !== owner.savedSourceFingerprint ||
        range.from < 0 || range.to > saved.normalizedSource.length || range.to <= range.from) return [];
    return [{ severity: "error" as const, code, message, ...(presentation ? { presentation } : {}), location }];
  });
  const acceptedCompileDiagnostics = graphCompileUnavailable
    ? [...(root?.artifact.parsed.diagnostics ?? []), ...currentRootBoundDiagnostics] : currentCompiled.diagnostics;
  const acceptedBindingDiagnostics = graphCompileUnavailable ? [] : currentCompiled.bindingIssueDiagnostics ?? [];
  const acceptedLintDiagnostics = graphCompileUnavailable ? [] : analyzeDslLintDiagnostics(currentCompiled);
  const rootLintDiagnostics = analyzeMultiDocumentLintDiagnostics({ graph, moduleAnalysis })
    .filter(diagnostic => isCurrentRootRange(diagnostic.location))
    .map((diagnostic) => {
      const position = positionAt(lineStarts, source.normalizedSource.length, diagnostic.location.range.from);
      const asDslDiagnostic: DslDiagnostic = {
        severity: diagnostic.severity,
        line: position.line,
        column: position.column,
        message: diagnostic.message,
        presentation: diagnostic.presentation,
        sourceRevision: source.sourceRevision,
        physicalSpan: {
          segments: [diagnostic.location.range],
          sourceRevision: source.sourceRevision
        },
        exactSpanOnly: true,
        code: diagnostic.code
      };
      return diagnosticDto(asDslDiagnostic, source.sourceRevision, source.normalizedSource, lineStarts);
    });

  return {
    path: snapshot.path,
    sourceIdentity: snapshot.sourceIdentity,
    lifecycle: {
      sourceRevision: source.sourceRevision,
      automationRevision: snapshot.automationRevision,
      automationCompiledRevision: snapshot.automationCompiledRevision,
      currentCompiledSourceRevision: currentCompiled.spans.sourceMap.sourceRevision
    },
    compileStatus,
    currentSemantics: {
      available: currentSemanticsAvailable,
      sourceRevision: currentSemanticsAvailable
        ? currentCompiled.statementMap!.sourceRevision
        : null
    },
    diagnostics: {
      compile: acceptedCompileDiagnostics.map((diagnostic) =>
        diagnosticDto(diagnostic, source.sourceRevision, source.normalizedSource, lineStarts)
      ).concat(graphRootDiagnostics),
      binding: acceptedBindingDiagnostics.map((diagnostic) =>
        diagnosticDto(diagnostic, source.sourceRevision, source.normalizedSource, lineStarts)
      ),
      lint: acceptedLintDiagnostics.map((diagnostic) =>
        diagnosticDto(diagnostic, source.sourceRevision, source.normalizedSource, lineStarts)
      ).concat(rootLintDiagnostics),
      ...(dependencyDiagnostics.length ? { dependencies: dependencyDiagnostics } : {})
    },
    summary: {
      declarations,
      elements: currentSemanticsAvailable
        ? currentCompiled.document!.elements.map(elementSummary)
        : []
    }
  };
};
