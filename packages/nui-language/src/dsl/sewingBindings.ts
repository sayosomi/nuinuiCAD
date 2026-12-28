import { createGraphExternalNamespaceResolver, type MultiDocumentImportGraph } from "../document/multiDocumentImportGraph";
import type { MultiDocumentPublicApiEntry } from "../document/multiDocumentPublicApi";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { CompiledDslDocument } from "./dslDocument";
import type { ModuleSemanticAnalysis } from "./moduleSemanticTypes";
import type { SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference, parseDslSourceReferenceAt } from "./dslReferenceTokens";
import type { DslStatement } from "./dslTypes";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

export type SewingDocument = {
  statements: readonly DslStatement[];
  sourceText: string;
  documentId?: DocumentId;
  graph?: MultiDocumentImportGraph;
  sourceLexicalNamespace?: SourceLexicalNamespaceIndex;
  moduleSemanticAnalysis?: ModuleSemanticAnalysis;
};
export type SewingSource = Extract<DslStatement, { kind: "sewing" }>;
export type SewingBinding = {
  declaration: SewingSource;
  statementId: string;
  documentId?: DocumentId;
  instanceId?: string;
  importId?: string;
};

/** Panel points may select the endpoints of a path, never control
 * handles, arc centers or indexed occurrences. Shared by Pick and output. */
export function sewingGeometryReference(value: string) {
  const parsed = parseDslSourceReference(value);
  const ref = parseDslAuthoredGeometryOperandReference(value) ??
    (parsed.kind === "valid" && !parsed.reference.postfix?.length ? parsed.reference : undefined);
  if (!ref || ref.occurrenceRange || (ref.property && ref.property !== "start" && ref.property !== "end")) return;
  return ref;
}

/** The same public slot can bind a drawable or a captured value. Decide
 * from the lowered binding for this instance, including saved Modules. */
export function sewingPublishedGeometry(compiled: CompiledDslDocument, instanceId: string, exportName: string) {
  const receiver = compiled.moduleSemanticAnalysis?.instancesByStatementId.get(instanceId);
  if (!receiver || (compiled.moduleRuntimeContext && !receiver.identity)) return;
  const binding = compiled.moduleGeometryRuntime?.resolvePublishedGeometryInput?.({
    instanceStatementId: receiver.statementId, instanceIdentity: receiver.identity, exportName
  }, []);
  if (!binding || binding.exported.sourceSlot?.conditionalPoint) return;
  const { input } = binding;
  if (input.kind !== "drawable" && input.kind !== "geometryValue") return;
  if (input.pointKey && input.pointKey !== "start" && input.pointKey !== "end") return;
  // from(...) can lower to a staged drawable. The captured value still
  // has no stroke at its own authored declaration.
  const { exported } = binding;
  const documentId = exported.exportedIdentity?.documentId;
  const owner = documentId ? compiled.moduleRuntimeContext?.documentFor(documentId)?.statements : compiled.statements;
  const declaration = owner?.[exported.exportedStatementIndex];
  // A calculation-only call publishes values even for direct element
  // exports. It contributes no selectable Canvas elements.
  const call = compiled.statements[receiver.statementIndex];
  const drawable = call?.kind === "moduleInstance" && !call.calculationOnly &&
    input.kind === "drawable" && declaration?.kind === "element" &&
    !input.stagePath?.length && !input.pointKey;
  return { input, exported, drawable };
}

export const sewingReference = (value: string) => {
  const parsed = parseDslSourceReferenceAt(value, 0, value.length, { rolePostfix: true });
  if (parsed.kind !== "valid" || parsed.end !== value.length) return;
  const members: string[] = [];
  for (const postfix of parsed.reference.postfix ?? []) {
    if (postfix.kind !== "member" || postfix.optional) return;
    members.push(postfix.name);
  }
  return { path: parsed.reference.path, members };
};

/** Share the resolved instance and definition between binding and editing. */
export function sewingCallee(doc: SewingDocument, instanceId: string) {
  const analysis = doc.moduleSemanticAnalysis;
  const callee = analysis?.instancesByStatementId.get(instanceId)?.callee;
  const definition = callee?.definition ?? (callee && analysis?.definitionsByStatementId.get(callee.definitionStatementId));
  if (!definition || !callee) return;
  const documentId = callee.definitionDocumentId ?? doc.documentId;
  const foreign = documentId !== doc.documentId;
  return { definition, documentId, foreign };
}

/** Use the same saved catalog and exact instance callee as ordinary CAD references.
 * Panel exports live in the source export table, never in the list of drawables. */
export const bindSewingSource = (
  compiled: SewingDocument, index: number, value: string, operation: "panel" | "fabric"
): SewingBinding | undefined => {
  const namespace = compiled.sourceLexicalNamespace;
  const ref = sewingReference(value);
  if (!namespace || !ref) return;
  const { graph, documentId: owner } = compiled;
  const lookup = resolveSourceLexicalPath(namespace, index, ref.path, graph && owner ? {
    externalNamespaceResolver: createGraphExternalNamespaceResolver(graph, owner),
  } : {});
  if (lookup.kind === "external" && operation === "fabric" && !ref.members.length && graph) {
    const target = lookup.member.value as MultiDocumentPublicApiEntry;
    if (target.family !== "fabric") return;
    const { documentId, localIdentity: statementId } = target.identity;
    const document = graph.nodes.get(documentId)?.artifact;
    const declaration = document?.sourceLexicalNamespace.allDeclarations.find(item => item.statementId === statementId)?.statement;
    if (declaration?.kind === "sewing" && declaration.operation === operation && declaration.exported) {
      return { declaration, documentId, statementId, importId: lookup.namespace.statementId };
    }
    return;
  }
  if (lookup.kind !== "resolved") return;
  const { statement, statementId } = lookup.declaration;
  if (!ref.members.length && statement.kind === "sewing" && statement.operation === operation && !statement.enclosing) {
    return { declaration: statement, statementId, documentId: owner };
  }
  if (operation !== "panel" || ref.members.length !== 1 || statement.kind !== "moduleInstance") return;
  const callee = sewingCallee(compiled, statementId);
  if (!callee) return;
  const slot = callee.definition.sourceExportEntries?.find(item => item.name === ref.members[0] && item.layerKeywordSpan === undefined);
  if (!slot || slot.geometryOperand || slot.directParameter) return;
  const { documentId } = callee;
  const statements = documentId && documentId !== owner
    ? graph?.nodes.get(documentId)?.artifact.parsed.statements : compiled.statements;
  const declaration = statements?.[slot.targetStatementIndex];
  if (declaration?.kind !== "sewing" || declaration.operation !== "panel") return;
  return { declaration, statementId: slot.targetStatementId, documentId, instanceId: statementId };
};
