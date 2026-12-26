import { sameAuthoredDiagnosticFact } from "../dsl/dslDiagnosticFactIdentity";
import type { CompiledDslDocument } from "../dsl/dslDocument";
import type { DslDiagnostic, DslStatement } from "../dsl/dslTypes";
import type { SourceSnapshot } from "../dsl/logicalStatementSourceMap";
import { authoredStatementIdentityAt, authoredPhysicalOwnerForRange, createAuthoredPhysicalOwnerLookup, createAuthoredStatementIdentityLookup, authoredReadOnlyRangeMatches, safePhysicalSegments, sourceAndCompiledMatch } from "../dsl/sourceOwnership";
import type { ModuleRuntimeContext, ModuleRuntimeDocument } from "../dsl/moduleRuntimeContext";
import {
  qualifySemanticIdentity, sameDocumentSourceIdentity, sameDocumentSourceSnapshot, sourceIdentityOf,
  type DocumentId, type DocumentQualifiedSemanticIdentity, type DocumentSourceIdentity, type DocumentTextRange, type MultiDocumentSourceSnapshot
} from "./multiDocumentPrimitives";

export type SourceOperationFailure = {
  status: "missing" | "ambiguous" | "stale";
  reason: "graph" | "document" | "revision" | "content" | "statement" | "owner" | "range";
};

const failure = (status: SourceOperationFailure["status"], reason: SourceOperationFailure["reason"]): SourceOperationFailure =>
  ({ status, reason });

/** A physical authored location, not the declaration identity of its contents. */
export type AuthoredSourceOperationOwner = {
  source: DocumentSourceIdentity;
  statement: DocumentQualifiedSemanticIdentity;
  statementIndex: number;
  range: DocumentTextRange;
  expectedText: string;
};

export type AuthoredSourceOperationResult =
  | { status: "ready"; owner: AuthoredSourceOperationOwner }
  | SourceOperationFailure;

type ExactSourceDocument = {
  source: SourceSnapshot;
  document: ModuleRuntimeDocument;
  compiled: Pick<CompiledDslDocument, "statementMap" | "spans" | "sourceLexicalNamespace" | "transformationRecipes"> & {
    statements: readonly DslStatement[];
  };
};

const equalRange = (a: DocumentTextRange, b: DocumentTextRange) => a.from === b.from && a.to === b.to;

/** Shared graph/document join for Source ownership and receipt freshness. */
const exactGraphDocument = (context: ModuleRuntimeContext, documentId: DocumentId) => {
  const document = context.documentFor(documentId);
  const node = context.graph.nodes.get(documentId);
  if (!document || !node) return failure("missing", "document");
  if (context.documentsById.get(documentId) !== document ||
      document.source !== node.artifact.source || document.documentId !== documentId ||
      document.statements !== node.artifact.parsed.statements ||
      document.sourceLexicalNamespace !== node.artifact.sourceLexicalNamespace ||
      document.moduleSemanticAnalysis !== context.analysis.analysesByDocument.get(documentId) ||
      document.statementIdByStatementIndex !== node.artifact.statementIdByStatementIndex ||
      !sameDocumentSourceIdentity(document.sourceIdentity, sourceIdentityOf(document.source))) {
    return failure("stale", "document");
  }
  return { status: "ready" as const, document, node };
};

export const sourceOperationGraphDocument = (context: ModuleRuntimeContext, documentId: DocumentId) => {
  const exact = exactGraphDocument(context, documentId);
  return exact.status === "ready" && !exact.node.valid ? failure("stale", "document") : exact;
};

/** Preserve authored root diagnostics and document-qualified dependency
 * diagnostics from the same verified graph. A dependency range must never be
 * presented as a physical range in the current root editor. */
export const sourceDiagnosticGraphRootDiagnostics = (context:ModuleRuntimeContext,root:ModuleRuntimeDocument):readonly DslDiagnostic[] => {
  const rootProof=sourceOperationGraphDocument(context,context.rootDocumentId);
  if(!context.graph.valid||context.analysis.graph!==context.graph||context.rootDocumentId!==context.graph.rootDocumentId||
    rootProof.status!=="ready"||rootProof.document!==root)return [];
  const diagnostics=[...root.moduleSemanticAnalysis.diagnostics];
  for(const item of context.analysis.diagnostics){
    const exact=sourceOperationGraphDocument(context,item.location.source.documentId);
    if(exact.status!=="ready"||!sameDocumentSourceIdentity(exact.document.sourceIdentity,item.location.source))continue;
    const {range}=item.location,source=exact.document.source.normalizedSource;
    if(range.from<0||range.to<=range.from||range.to>source.length)continue;
    const current=exact.document===root;
    if(current&&item.authoredDiagnostic&&diagnostics.includes(item.authoredDiagnostic))continue;
    const prefix=source.slice(0,range.from),line=prefix.split("\n").length,column=range.from-prefix.lastIndexOf("\n");
    // Graph receipts preserve source-owned type facts. Do not transfer a
    // dependency's local physical ranges, binding IDs or navigation target.
    const authored = item.authoredDiagnostic;
    const projected:DslDiagnostic={severity:"error",code:item.code,message:item.message,line,column,location:item.location,
      exactSpanOnly:true,...(current&&root.source.kind==="root-current"?{physicalSpan:{sourceRevision:root.source.sourceRevision,segments:[range]}}:{}),
      ...(item.presentation?{presentation:item.presentation}:{}),
      ...(authored?.expectedType?{expectedType:authored.expectedType}:{}),
      ...(authored?.actualType?{actualType:authored.actualType}:{})};
    if(!diagnostics.some(existing=>sameAuthoredDiagnosticFact(existing,projected)))diagnostics.push(projected);
  }
  // The binding and numeric compiler ordinarily publishes these exact
  // source diagnostics. That path cannot be admitted for this invalid
  // graph, so use the source-only receipts from the same analysis.
  for(const [documentId] of context.graph.nodes){
    const exact=sourceOperationGraphDocument(context,documentId);
    if(exact.status!=="ready")continue;
    const doc=exact.document,source=doc.source;
    const sourceRevision=source.kind==="root-current"?source.sourceRevision:0;
    for(const receipts of [doc.moduleSemanticAnalysis.rootScalarSourceReferenceDiagnostics,doc.moduleSemanticAnalysis.rootScalarSourceCheckedDiagnostics]){
      for(const [id,rows] of receipts??[]){
        for(const row of rows){
          const span=row.physicalSpan,index=row.statementIndex;
          if(index===undefined||doc.statementIdByStatementIndex.get(index)!==id||span?.sourceRevision!==sourceRevision||
            span.segments.length!==1)continue;
          const range=span.segments[0]!;
          if(range.from<0||range.to<=range.from||range.to>source.normalizedSource.length||
            !doc.statements[index]||!ownsRange({normalizedSource:source.normalizedSource,sourceRevision},doc.statements[index]!,range))continue;
          const projected=doc===root?row:{...row,physicalSpan:undefined,relatedInformation:undefined,exactSpanOnly:true as const,
            location:{source:doc.sourceIdentity,range}};
          if(!diagnostics.some(existing=>sameAuthoredDiagnosticFact(existing,projected)))diagnostics.push(projected);
        }
      }
    }
  }
  return diagnostics;
};

/** Establish the exact root's authored identity, not graph executability.
 * Incomplete authoring projections may retain the root analysis; an invalid
 * graph never excuses mixed snapshots or unrelated semantic frames. */
export const sourceOperationReadOnlyRootContext = (compiled: CompiledDslDocument) => {
  const context = compiled.moduleRuntimeContext;
  if (!context || context.analysis.graph !== context.graph || context.rootDocumentId !== context.graph.rootDocumentId)
    return failure("missing", "graph");
  const root = exactGraphDocument(context, context.rootDocumentId);
  if (root.status !== "ready") return failure("stale", "graph");
  // compileDslDocument borrows the exact root analysis from this context.
  // Same root bytes and ID roster do not imply that typed references were
  // analyzed against the same saved graph. Refuse mixed compiler frames.
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (semantic !== root.document.moduleSemanticAnalysis ||
      (compiled.moduleSemanticAnalysis && compiled.sourceSemanticAnalysis &&
        compiled.sourceSemanticAnalysis !== root.document.moduleSemanticAnalysis)) {
    return failure("stale", "graph");
  }
  if (!sameDocumentSourceSnapshot(root.document.source, context.graph.rootSource) ||
      root.document.source.kind !== "root-current" || !sourceAndCompiledMatch(root.document.source, compiled)) {
    return failure("stale", "graph");
  }
  return { status: "ready" as const, context, rootDocument: root.document, rootNode: root.node };
};

const sourceOperationGraphContextForPurpose = (compiled: CompiledDslDocument, purpose:"authoring"|"read-only") => {
  const root = sourceOperationReadOnlyRootContext(compiled);
  if (root.status !== "ready") return root;
  if (!root.context.valid || !root.context.graph.valid || !root.rootNode.valid ||
      (purpose==="authoring"&&root.context.graph.rootPurpose === "formal-output")) return failure("missing", "graph");
  return { status: "ready" as const, context: root.context, rootDocument: root.rootDocument };
};

/** Authoring operations retain the existing formal-output refusal. */
export const sourceOperationGraphContext=(compiled:CompiledDslDocument)=>sourceOperationGraphContextForPurpose(compiled,"authoring");
/** Read-only geometry navigation may inspect a formal-output graph, but
 * the exact root/analysis/source ownership checks remain identical. */
export const sourceOperationReadOnlyGraphContext=(compiled:CompiledDslDocument)=>sourceOperationGraphContextForPurpose(compiled,"read-only");

/** Borrow the exact current graph root for a caller-provided Source snapshot. */
export const sourceOperationGraphRootForSnapshot = (compiled:CompiledDslDocument, source:SourceSnapshot) => {
  if(!sourceAndCompiledMatch(source,compiled))return failure("stale","content");
  return sourceOperationGraphContext(compiled);
};

const sourceDocument = (
  compiled: CompiledDslDocument, source: MultiDocumentSourceSnapshot
): { status: "ready"; value: ExactSourceDocument } | SourceOperationFailure => {
  const authority = sourceOperationGraphContext(compiled);
  if (authority.status !== "ready") return authority;
  const exact = sourceOperationGraphDocument(authority.context, source.documentId);
  if (exact.status !== "ready") return exact;
  const { document, node } = exact;
  if (!sameDocumentSourceIdentity(document.sourceIdentity, sourceIdentityOf(source))) return failure("stale", "revision");
  if (document.source.normalizedSource !== source.normalizedSource) return failure("stale", "content");
  const parse = node.artifact.parsed;
  const snapshot = { normalizedSource: source.normalizedSource, sourceRevision: source.kind === "root-current" ? source.sourceRevision : 0 };
  const owner = source.kind === "root-current" ? compiled : {
    statementMap: document.statementMap, statements: document.statements,
    sourceLexicalNamespace: document.sourceLexicalNamespace,
    spans: { sourceMap: parse.sourceMap, logicalStatementByRangeFrom: parse.logicalStatementByRangeFrom }
  };
  if (!sourceAndCompiledMatch(snapshot, owner)) return failure("stale", "content");
  return { status: "ready", value: { source: snapshot, document, compiled: owner } };
};

const ownsRange = (
  source: SourceSnapshot, statement: DslStatement, range: DocumentTextRange
): boolean => {
  if (statement.sourceRevision !== source.sourceRevision || statement.documentRange.sourceRevision !== source.sourceRevision ||
      range.from < statement.documentRange.from || range.to > statement.documentRange.to) return false;
  const segments = safePhysicalSegments(source, statement.physicalSpan);
  return !!segments?.length && segments.some(segment => segment.from <= range.from && range.from < segment.to) &&
    segments.some(segment => segment.from < range.to && range.to <= segment.to);
};

type AuthoredSourceOwnerInput = {
  compiled: CompiledDslDocument;
  source: MultiDocumentSourceSnapshot;
  range: DocumentTextRange;
  expectedText: string;
  expectedStatement?: DocumentQualifiedSemanticIdentity;
};

const validOwnerRange = ({ source, document }: ExactSourceDocument, input: AuthoredSourceOwnerInput): SourceOperationFailure | null => {
  const { range } = input;
  if (!Number.isSafeInteger(range.from) || !Number.isSafeInteger(range.to) ||
      range.from < 0 || range.to <= range.from || range.to > source.normalizedSource.length ||
      source.normalizedSource.slice(range.from, range.to) !== input.expectedText) return failure("stale", "range");
  if (input.expectedStatement && input.expectedStatement.documentId !== document.documentId) return failure("stale", "owner");
  return null;
};

/** All source operations share the same exact compiler/graph statement
 * identity and physical owner proof, independent of the selector used to
 * disambiguate it. */
const proveAuthoredOwner = (
  { compiled, document, source }: ExactSourceDocument,
  input: AuthoredSourceOwnerInput,
  selected: number,
  identityAt=(index:number)=>authoredStatementIdentityAt(compiled,index)
): AuthoredSourceOperationResult => {
  const { range } = input;
  if (input.expectedStatement &&
      document.statementMap.statementIndexByStatementId?.get(input.expectedStatement.localIdentity) !== selected) {
    return failure("stale", "owner");
  }
  const statement = compiled.statements[selected]!;
  const graphStatement = document.statements[selected];
  if (!graphStatement || statement.kind !== graphStatement.kind ||
      !equalRange(statement.documentRange, graphStatement.documentRange) ||
      statement.documentRange.startLine !== graphStatement.documentRange.startLine ||
      statement.documentRange.endLine !== graphStatement.documentRange.endLine ||
      statement.physicalSpan.segments.length !== graphStatement.physicalSpan.segments.length ||
      statement.physicalSpan.segments.some((segment, i) => !equalRange(segment, graphStatement.physicalSpan.segments[i]!)) ||
      !ownsRange(source, graphStatement, range)) return failure("stale", "owner");
  const identity = identityAt(selected);
  if (identity.status !== "ready") return failure(identity.status, "owner");
  const id = identity.statementId;
  if (document.statementIdByStatementIndex.get(selected) !== id ||
      compiled.statementMap?.statementIndexByStatementId?.get(id) !== selected ||
      document.statementMap.statementIndexByStatementId?.get(id) !== selected ||
      (input.expectedStatement && input.expectedStatement.localIdentity !== id)) return failure("stale", "owner");
  return { status: "ready", owner: {
    source: sourceIdentityOf(input.source), statement: qualifySemanticIdentity(document.documentId, id),
    statementIndex: selected, range: { ...range }, expectedText: input.expectedText
  } };
};

/** Resolve an exact authored range against the existing compiler and graph.
 * A parser-projected substatement has a narrower physical range than its
 * container. Equal or crossing claims remain ambiguous. An explicit typed
 * owner must agree with the resulting physical owner. */
export const queryAuthoredSourceOperationOwner = (input: AuthoredSourceOwnerInput): AuthoredSourceOperationResult => {
  const exact = sourceDocument(input.compiled, input.source);
  if (exact.status !== "ready") return exact;
  const { compiled, source } = exact.value;
  const { range } = input;
  const invalid = validOwnerRange(exact.value, input);
  if (invalid) return invalid;
  const physical = authoredPhysicalOwnerForRange(source, compiled, range);
  if (physical.status !== "ready") return physical;
  return proveAuthoredOwner(exact.value, input, physical.statementIndex);
};

/** Exact graph/source custody and physical claims, indexed once for a batch
 * of sites in the same current source. This cannot be reused across edits. */
export const createAuthoredSourceOperationOwnerLookup=(compiled:CompiledDslDocument,source:MultiDocumentSourceSnapshot)=>{
  const exact=sourceDocument(compiled,source);
  if(exact.status!=="ready")return ():AuthoredSourceOperationResult=>exact;
  const physicalAt=createAuthoredPhysicalOwnerLookup(exact.value.source,exact.value.compiled);
  const identityAt=createAuthoredStatementIdentityLookup(exact.value.compiled);
  return (site:Pick<AuthoredSourceOwnerInput,"range"|"expectedText"|"expectedStatement">):AuthoredSourceOperationResult=>{
    const input={compiled,source,...site};
    const invalid=validOwnerRange(exact.value,input);
    if(invalid)return invalid;
    const physical=physicalAt(site.range);
    if(physical.status!=="ready")return physical;
    return proveAuthoredOwner(exact.value,input,physical.statementIndex,identityAt);
  };
};

/** Read-only declaration-name owner, distinct from the general statement
 * envelope used for mutation. Several canonical projections (e.g. named
 * generated parts) may have the same full physical statement envelope but
 * different parser-owned name leaves. Require a single exact non-overlapping
 * name claim on both compiler and graph; do not infer from projection order
 * or a runtime name. General source range/write proof above remains strict. */
export const queryAuthoredSourceDeclarationNameOwner = (
  input: AuthoredSourceOwnerInput & { expectedStatement: DocumentQualifiedSemanticIdentity }
): AuthoredSourceOperationResult => {
  const exact = sourceDocument(input.compiled, input.source);
  if (exact.status !== "ready") return exact;
  const invalid = validOwnerRange(exact.value, input);
  if (invalid) return invalid;
  const { compiled, document, source } = exact.value;
  const nameMatches = (statements: readonly DslStatement[]) => statements.flatMap((statement, index) => {
    const segments = safePhysicalSegments(source, statement.namePhysicalSpan);
    return segments?.some(segment => segment.from < input.range.to && input.range.from < segment.to) ? [index] : [];
  });
  const current = nameMatches(compiled.statements);
  const graph = nameMatches(document.statements);
  if (current.length !== 1 || graph.length !== 1) return failure(
    current.length > 1 || graph.length > 1 ? "ambiguous" : "missing", "range");
  const selected = current[0]!;
  if (graph[0] !== selected) return failure("stale", "owner");
  for (const statement of [compiled.statements[selected]!, document.statements[selected]!]) {
    const segments = safePhysicalSegments(source, statement.namePhysicalSpan);
    if (statement.name !== input.expectedText || segments?.length !== 1 ||
        !equalRange(segments[0]!, input.range)) return failure("stale", "range");
  }
  return proveAuthoredOwner(exact.value, input, selected);
};

/** Both endpoints of a published read-only definition must belong to their
 * exact current compiler document. Equal parser projections are allowed
 * for the canonical identifier's read-only location, never for edits. */
export const authoredGraphReadOnlyRangeMatches=(input:{
  compiled:CompiledDslDocument;source:MultiDocumentSourceSnapshot;range:DocumentTextRange
}):boolean=>{
  const exact=sourceDocument(input.compiled,input.source);
  return exact.status==="ready"&&authoredReadOnlyRangeMatches(exact.value.source,exact.value.compiled,input.range);
};
